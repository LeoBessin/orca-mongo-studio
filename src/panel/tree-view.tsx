// Connections tab: the tree, its filter and favourites, and the details of the selected node. A
// node's actions are in its right-click menu (tree-menu.ts); every connection-level action is also
// in the command palette.
import {
  Box,
  Button,
  Callout,
  CodeView,
  EmptyState,
  IconButton,
  Input,
  KeyValue,
  Link,
  read,
  Row,
  Separator,
  set,
  Skeleton,
  Text,
  Toolbar,
  Tree,
  update,
  type IconName,
  type OrcaNode,
  type TreeItem
} from 'orca'
import type { ConnectionSummary, TreeNode } from '../protocol'
import type { NodeKind } from '../shared/nodes'
import { closeAdminTabsFor } from './admin-state'
import { clipboard, clipText } from './data-state'
import { openTasks } from './tasks-state'
import { NoticeCallout } from './notice-view'
import { openSettings } from './settings-state'
import { StudioTabButton, studioButtonInTabs } from './studio-tab'
import { closeTabsFor, openCollection } from './collection-state'
import { menuProp } from './menu'
import { act, connectionIdOf, nodeMenu } from './tree-menu'
import {
  children,
  savedGroups,
  collapsedRoots,
  FAV_PREFIX,
  GROUP_PREFIX,
  realKey,
  confirmDelete,
  connect,
  connections,
  deleteConnection,
  details,
  expanded,
  filter,
  nodeIndex,
  notice,
  oidc,
  openNewConnection,
  refreshNode,
  refreshState,
  renameGroup,
  renamingGroup,
  selected,
  selectNode,
  toggleNode,
  view
} from './state'

const ICONS: Record<NodeKind, IconName> = {
  group: 'folder',
  conn: 'database',
  db: 'layers',
  coll: 'file-text',
  view: 'filter',
  timeseries: 'activity',
  bucket: 'package',
  indexes: 'zap',
  index: 'zap',
  users: 'agent',
  user: 'agent',
  roles: 'flag',
  role: 'flag',
  message: 'info'
}


function nodeItem(node: TreeNode): TreeItem {
  const item: TreeItem = { key: node.key, label: node.label, icon: ICONS[node.kind] }
  if (node.description) item.description = node.description
  if (node.disabled) item.disabled = true
  if (node.hasChildren) {
    const loaded = read(children)[node.key]
    if (loaded?.status === 'ok') item.children = loaded.nodes.map(nodeItem)
    else if (loaded?.status === 'error') item.children = [errorItem(node.key, loaded.message)]
    else item.hasChildren = true
  }
  return item
}

function errorItem(parent: string, message: string): TreeItem {
  return { key: `${parent}/message:error`, label: message, icon: 'error', disabled: true }
}

function connectionItem(c: ConnectionSummary): TreeItem {
  return nodeItem({
    key: `conn:${encodeURIComponent(c.id)}`,
    kind: 'conn',
    label: c.name,
    description: [c.subtitle, c.readOnly ? 'read only' : '', c.connected ? 'connected' : ''].filter(Boolean).join(' · '),
    hasChildren: true
  })
}

/** Keeps items whose label matches, and the parents of those that do. */
function filterItems(items: readonly TreeItem[], text: string): TreeItem[] {
  if (!text) return [...items]
  const needle = text.toLowerCase()
  const out: TreeItem[] = []
  for (const item of items) {
    const kids = item.children ? filterItems(item.children, text) : []
    if (item.label.toLowerCase().includes(needle) || kids.length) {
      out.push(item.children ? { ...item, children: kids.length ? kids : item.children } : item)
    }
  }
  return out
}

function treeItems(): TreeItem[] {
  const state = read(connections)
  if (!state) return []
  const items: TreeItem[] = []
  if (state.favourites.length) {
    items.push({
      key: 'favourites',
      label: 'Favourites',
      icon: 'star',
      description: String(state.favourites.length),
      children: state.favourites.map((f) => ({ key: `${FAV_PREFIX}${f.key}`, label: f.label, description: f.path, icon: ICONS[f.kind] }))
    })
  }
  // The same group list the connection form suggests from, so the two never disagree on a name.
  const byId = new Map(state.connections.map((c) => [c.id, c]))
  const grouped = new Set<string>()
  for (const g of read(savedGroups)) {
    const members = g.ids.map((id) => byId.get(id)).filter((c): c is ConnectionSummary => Boolean(c))
    for (const id of g.ids) grouped.add(id)
    items.push({ key: `${GROUP_PREFIX}${encodeURIComponent(g.name)}`, label: g.name, icon: 'folder', description: String(members.length), children: members.map(connectionItem) })
  }
  items.push(...state.connections.filter((c) => !grouped.has(c.id)).map(connectionItem))
  return filterItems(items, read(filter).trim())
}


/** Renaming a group, opened from its menu: the name is typed here, under the tree. */
function renameRow(): OrcaNode {
  const renaming = read(renamingGroup)
  if (!renaming) return null
  return (
    <Row gap="xs" align="end">
      <Input label="Group name" value={renaming.to} onChange={(to) => set(renamingGroup, { from: renaming.from, to })} onSubmit={(to) => act(() => renameGroup(renaming.from, to))()} />
      <Button variant="solid" tone="accent" onPress={act(() => renameGroup(renaming.from, renaming.to))}>Rename</Button>
      <Button variant="ghost" onPress={() => set(renamingGroup, null)}>Cancel</Button>
    </Row>
  )
}

function isOpenable(key: string): boolean {
  const kind = read(nodeIndex)[key]?.kind
  return kind === 'coll' || kind === 'view' || kind === 'timeseries'
}

function detailsBlock(): OrcaNode {
  const d = read(details)
  const key = read(selected)
  if (!d || !key || d.key !== realKey(key)) return null
  if (d.status === 'loading') return <Skeleton lines={4} label="Loading details" />
  if (d.status === 'error') return <Callout tone="danger" icon="error">{d.error}</Callout>
  const data = d.data!
  return (
    <Box gap="sm">
      <Separator />
      <Box gap="none">
        <Text weight="semibold" truncate>{data.title}</Text>
        <Text muted size="xs">{data.subtitle}</Text>
      </Box>
      {data.items.length ? <KeyValue label={`${data.title} details`} items={data.items} /> : null}
      {data.json ? <CodeView label={data.subtitle === 'Connection' ? 'Connection string' : 'Definition'} code={data.json} language={data.subtitle === 'Connection' ? 'text' : 'json'} wrap maxHeight="md" /> : null}
    </Box>
  )
}

export function TreeView(): OrcaNode {
  const state = read(connections)
  const sel = read(selected)
  const pending = read(confirmDelete)
  const sign = read(oidc)
  const n = read(notice)
  const clip = read(clipboard)
  // A notice is about the last action, run from a node's menu: it shows under the tree. With no
  // connections (or none loaded yet) there is no tree, and it shows at the top.
  const noticeView = n ? <NoticeCallout notice={n} onDismiss={() => set(notice, null)} /> : null
  return (
    <Box gap="md">
      <Toolbar label="Connections">
        <IconButton icon="add" label="New connection" variant="solid" tone="accent" onPress={() => openNewConnection()} />
        <IconButton icon="download" label="Import connections" onPress={() => set(view, 'transfer')} />
        <IconButton icon="upload" label="Export connections" onPress={() => set(view, 'transfer')} />
        <IconButton icon="rocket" label="Saved tasks" onPress={() => openTasks()} />
        <IconButton icon="settings" label="Settings" onPress={() => openSettings()} />
        {studioButtonInTabs() ? null : <StudioTabButton icon="open-external" />}
        <IconButton icon="refresh" label="Refresh all" onPress={act(async () => {
          await refreshState()
          for (const key of read(expanded)) if (/^conn:[^/]+$/.test(key)) await refreshNode(key)
        })} />
      </Toolbar>
      {state?.secretsProtection === 'unavailable' ? (
        <Callout tone="warning" icon="warning" title="Secrets are not saved">
          Orca can't encrypt secrets on this computer, so passwords and keys are kept only until the plugin stops. Set up your system keyring to save them.
        </Callout>
      ) : null}
      {sign ? (
        <Callout tone="accent" icon="link" title={`Sign in to ${sign.name}`}>
          <Link href={sign.url}>Open the sign-in page</Link> in your browser. Mongo Studio connects once you have signed in.
        </Callout>
      ) : null}
      {clip ? (
        <Row gap="xs" align="center" justify="between">
          <Text size="xs" muted truncate>{`Clipboard: ${clipText(clip)}`}</Text>
          <IconButton icon="close" label="Clear the clipboard" variant="ghost" size="xs" onPress={() => set(clipboard, null)} />
        </Row>
      ) : null}
      {!state || state.connections.length === 0 ? noticeView : null}
      {!state ? (
        <Skeleton lines={5} label="Loading connections" />
      ) : state.connections.length === 0 ? (
        <EmptyState icon="database" title="No connections yet" description="Add a MongoDB server or Atlas cluster, or import connection strings or a Compass export.">
          <Row gap="xs" justify="center">
            <Button variant="solid" tone="accent" icon="add" onPress={() => openNewConnection()}>New connection</Button>
            <Button icon="download" onPress={() => set(view, 'transfer')}>Import</Button>
          </Row>
        </EmptyState>
      ) : (
        <Box gap="md">
          <Box gap="sm">
          <Input label="Filter" labelHidden type="search" placeholder="Filter loaded connections, databases and collections" value={read(filter)} onChange={(v) => set(filter, v)} />
          <Tree
            label="Connections"
            items={treeItems()}
            expanded={[...read(expanded), ...rootKeys().filter((k) => !read(collapsedRoots).includes(k))]}
            {...(sel ? { selected: sel } : {})}
            maxHeight="lg"
            {...menuProp<{ key: string }>('Tree', ({ key }) => nodeMenu(key))}
            onToggle={({ key, expanded: open }) => {
              if (rootKeys().includes(key)) update(collapsedRoots, (prev) => (open ? prev.filter((k) => k !== key) : [...prev, key]))
              else void act(() => toggleNode(key, open))()
            }}
            onSelect={({ key }) => void act(() => selectNode(key))()}
            onAction={({ key }) => {
              const real = realKey(key)
              const id = connectionIdOf(real)
              if (/^conn:[^/]+$/.test(real) && id) void act(() => connect(id))()
              else if (isOpenable(real)) void act(() => openCollection(real))()
              else void act(() => toggleNode(real, !read(expanded).includes(real)))()
            }}
          />
          </Box>
          <Separator />
          {renameRow() ?? <Text muted size="xs">Right-click a connection, database or collection for its actions, or select it and press Shift+F10. Enter connects, or opens a collection.</Text>}
          {noticeView}
          {pending ? (
            <Callout tone="danger" icon="warning" title={`Delete "${pending.name}"?`}>
              <Box gap="sm">
                <Text>The connection, its saved passwords and keys, and the saved tasks that use it are removed. Your databases are not touched.</Text>
                <Row gap="xs">
                  <Button variant="solid" tone="danger" onPress={act(async () => {
                    closeTabsFor(pending.id)
                    closeAdminTabsFor(pending.id)
                    await deleteConnection(pending.id)
                  })}>Delete connection</Button>
                  <Button variant="ghost" onPress={() => set(confirmDelete, null)}>Cancel</Button>
                </Row>
              </Box>
            </Callout>
          ) : null}
          {detailsBlock()}
        </Box>
      )}
    </Box>
  )
}

/** Favourites and group rows: open unless the person closed them. */
function rootKeys(): string[] {
  if (!read(connections)) return []
  return ['favourites', ...read(savedGroups).map((g) => `${GROUP_PREFIX}${encodeURIComponent(g.name)}`)]
}
