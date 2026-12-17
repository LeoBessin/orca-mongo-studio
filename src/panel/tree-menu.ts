// The Connections tree's right-click menus (see menu.ts): for a group, a connection, a database,
// a collection, view or time-series collection, its indexes, a GridFS bucket, and users and roles.
// They are where a node's actions are, besides Enter (connect, or open) and the tabs they open;
// drops open the tab where the drop is, and ask there exactly as its button does.
import { read, set } from '../ui'
import { parseNodeKey, type NodeKind } from '../shared/nodes'
import { aguard, isReadOnly, nodeNamespace } from './admin-state'
import { openAggregationForNode } from './aggregate-state'
import { openCompare } from './compare-state'
import { openCollection } from './collection-state'
import { clipboard, clipText, copyToClipboard, type Clip } from './data-state'
import { openDatabase, openNewDatabase } from './database-state'
import { openExport, paste, type PasteTarget } from './export-state'
import { openGridfs } from './gridfs-state'
import { openImport } from './import-state'
import { askConfirm, askDropIndex, manageTabId, openManage } from './manage-state'
import { copyText, tidy, type Menu, type MenuEntry, type MenuItem } from './menu'
import { openSchema } from './schema-state'
import { openServer } from './server-state'
import {
  busy,
  cloneConnection,
  confirmDelete,
  connect,
  connections,
  disconnect,
  GROUP_PREFIX,
  nodeIndex,
  notice,
  openEditConnection,
  openNewConnection,
  realKey,
  refreshNode,
  renameGroup,
  renamingGroup,
  toggleFavourite
} from './state'
import { openUsers } from './users-state'

export function connectionIdOf(key: string): string | null {
  const m = /^conn:([^/]+)/.exec(key)
  return m ? decodeURIComponent(m[1]!) : null
}

/** Runs a tree action and shows its error under the tree instead of losing it. */
export function act(run: () => Promise<unknown> | unknown): () => Promise<void> {
  return async () => {
    try {
      await run()
    } catch (error) {
      set(notice, { tone: 'danger', text: error instanceof Error ? error.message : String(error) })
    }
  }
}

/** Whether what the clipboard holds can be pasted on this node: documents and collections into a
 *  collection or database, a database onto a connection. */
export function pasteFits(clip: Clip, at: PasteTarget): boolean {
  return at.collection !== undefined ? clip.kind !== 'database' : at.db !== undefined ? true : clip.kind === 'database'
}

export function copied(clip: Clip): void {
  copyToClipboard(clip)
  set(notice, { tone: 'neutral', text: `Copied ${clipText(clip)}. Select a connection, database or collection, on any connection, and press Paste.` })
}

const READ_ONLY = 'This connection is read only.'

/** Paste, when the clipboard holds something that fits here. */
function pasteItem(at: PasteTarget, readOnly: boolean): MenuItem | null {
  const clip = read(clipboard)
  if (!clip || !pasteFits(clip, at)) return null
  return { label: `Paste ${clipText(clip)}`, icon: 'copy', ...(readOnly ? { disabled: READ_ONLY } : {}), run: act(() => paste(clip, at)) }
}

function copyName(name: string, what: string): MenuItem {
  return {
    label: 'Copy name',
    icon: 'copy',
    ...(name ? {} : { disabled: 'There is nothing to copy.' }),
    run: act(async () => {
      await copyText(name)
      set(notice, { tone: 'neutral', text: `Copied the ${what} name ${name}.` })
    })
  }
}

/** The menu of a node of the Connections tree, by its key (a favourite's or group's included). */
export function nodeMenu(key: string): Menu {
  if (key.startsWith(GROUP_PREFIX)) return groupMenu(decodeURIComponent(key.slice(GROUP_PREFIX.length)))
  const real = realKey(key)
  const meta = read(nodeIndex)[real]
  const id = connectionIdOf(real)
  if (!meta || !id || meta.kind === 'message') return []
  const readOnly = isReadOnly(id)
  const isFavourite = read(connections)?.favourites.some((f) => f.key === real) ?? false
  const tail: MenuEntry[] = [
    'separator',
    { label: 'Refresh', icon: 'refresh', run: act(() => refreshNode(real)) },
    { label: isFavourite ? 'Remove from favourites' : 'Add to favourites', icon: 'star', run: act(() => toggleFavourite(real)) }
  ]
  if (meta.kind === 'conn') return connectionMenu(id, real)
  const target = nodeNamespace(real)
  const ns = target.ns
  if (meta.kind === 'db' && target.db) {
    const db = target.db
    return tidy([
      { label: 'Manage database', icon: 'settings', run: act(() => openDatabase(id, db)) },
      { label: 'New collection…', icon: 'add', ...(readOnly ? { disabled: READ_ONLY } : {}), run: act(() => openDatabase(id, db, 'create')) },
      { label: 'Users and roles', icon: 'agent', run: act(() => openUsers(id, db)) },
      'separator',
      { label: 'Import into this database…', icon: 'download', ...(readOnly ? { disabled: READ_ONLY } : {}), run: () => openImport({ connectionId: id, db }) },
      { label: 'Export or copy the database…', icon: 'upload', run: () => openExport({ kind: 'database', connectionId: id, db }) },
      { label: 'Copy, to paste on a connection', icon: 'copy', run: () => copied({ kind: 'database', connectionId: id, db }) },
      pasteItem({ connectionId: id, db }, readOnly),
      copyName(db, 'database'),
      ...tail,
      'separator',
      { label: 'Drop database…', icon: 'delete', danger: true, ...(readOnly ? { disabled: READ_ONLY } : {}), run: act(() => openDatabase(id, db, 'drop')) }
    ])
  }
  const collKind = (): NodeKind => parseNodeKey(real).find((s) => s.kind === 'coll' || s.kind === 'timeseries')?.kind ?? 'coll'
  if ((meta.kind === 'indexes' || meta.kind === 'index') && ns) {
    const index = meta.kind === 'index' ? meta.label : undefined
    return tidy([
      { label: 'Manage indexes', icon: 'settings', run: act(() => openManage(ns, collKind(), { section: 'indexes', ...(index ? { index } : {}) })) },
      index ? copyName(index, 'index') : null,
      ...tail,
      index ? 'separator' : null,
      index
        ? {
            label: 'Drop index…',
            icon: 'delete',
            danger: true,
            ...(readOnly ? { disabled: READ_ONLY } : index === '_id_' ? { disabled: 'The _id index is never dropped.' } : {}),
            run: act(async () => {
              await openManage(ns, collKind(), { section: 'indexes', index })
              await aguard(manageTabId(ns), () => askDropIndex(manageTabId(ns), index))()
            })
          }
        : null
    ])
  }
  if (meta.kind === 'bucket' && ns) {
    return tidy([{ label: 'Browse files', icon: 'package', run: act(() => openGridfs(id, ns.db, ns.collection)) }, copyName(ns.collection, 'bucket'), ...tail])
  }
  if ((meta.kind === 'users' || meta.kind === 'user' || meta.kind === 'roles' || meta.kind === 'role') && target.db) {
    const db = target.db
    const focus = meta.kind === 'user' ? { user: meta.label } : meta.kind === 'role' ? { role: meta.label } : undefined
    return tidy([
      { label: 'Manage users and roles', icon: 'agent', run: act(() => openUsers(id, db, focus)) },
      meta.kind === 'user' || meta.kind === 'role' ? copyName(meta.label, meta.kind) : null,
      ...tail
    ])
  }
  const openable = meta.kind === 'coll' || meta.kind === 'view' || meta.kind === 'timeseries'
  if (!openable || !ns) return tidy(tail)
  const kind = meta.kind
  const view = kind === 'view'
  return tidy([
    { label: view ? 'Open view' : 'Open', icon: 'open-external', run: act(() => openCollection(real)) },
    { label: 'Aggregate', icon: 'layers', run: act(() => openAggregationForNode(real)) },
    'separator',
    { label: view ? 'Manage the view' : 'Manage the collection', icon: 'settings', run: act(() => openManage(ns, kind)) },
    view ? null : { label: 'Indexes', icon: 'zap', run: act(() => openManage(ns, kind, { section: 'indexes' })) },
    { label: 'Schema', icon: 'bar-chart-3', run: act(() => openSchema(ns, kind)) },
    { label: 'Compare with another collection…', icon: 'branch', run: () => openCompare(ns, kind) },
    'separator',
    view ? null : { label: 'Import into this collection…', icon: 'download', ...(readOnly ? { disabled: READ_ONLY } : {}), run: () => openImport(ns) },
    { label: 'Export…', icon: 'upload', run: () => openExport({ kind: 'query', ns, collKind: kind }) },
    { label: 'Copy, to paste into another database or connection', icon: 'copy', run: () => copied({ kind: 'collection', ns, collKind: kind }) },
    view ? null : pasteItem({ connectionId: ns.connectionId, db: ns.db, collection: ns.collection }, readOnly),
    copyName(ns.collection, view ? 'view' : 'collection'),
    ...tail,
    'separator',
    {
      label: view ? 'Drop view…' : 'Drop collection…',
      icon: 'delete',
      danger: true,
      ...(readOnly ? { disabled: READ_ONLY } : {}),
      run: act(async () => {
        // The confirmation shows in the tab's danger zone, which is always open.
        await openManage(ns, kind)
        await aguard(manageTabId(ns), () => askConfirm(manageTabId(ns), 'drop'))()
      })
    }
  ])
}

function connectionMenu(id: string, key: string): Menu {
  const summary = read(connections)?.connections.find((c) => c.id === id)
  const connected = summary?.connected ?? false
  const notConnected = connected ? {} : { disabled: 'Connect first.' }
  return tidy([
    connected
      ? { label: 'Disconnect', icon: 'stop', run: act(() => disconnect(id)) }
      : { label: 'Connect', icon: 'play', ...(read(busy) === key ? { disabled: 'Connecting…' } : {}), run: act(() => connect(id)) },
    { label: 'Edit connection', icon: 'edit', run: act(() => openEditConnection(id)) },
    { label: 'Clone connection', icon: 'copy', run: act(() => cloneConnection(id)) },
    'separator',
    { label: 'Refresh', icon: 'refresh', ...notConnected, run: act(() => refreshNode(key)) },
    { label: 'Server status and operations', icon: 'gauge', ...notConnected, run: act(() => openServer(id)) },
    { label: 'New database…', icon: 'add', ...(connected ? (summary?.readOnly ? { disabled: READ_ONLY } : {}) : notConnected), run: () => openNewDatabase(id) },
    connected ? pasteItem({ connectionId: id }, summary?.readOnly ?? false) : null,
    copyName(summary?.name ?? '', 'connection'),
    'separator',
    { label: 'Delete connection…', icon: 'delete', danger: true, run: () => set(confirmDelete, { id, name: summary?.name ?? '' }) }
  ])
}

function groupMenu(group: string): Menu {
  return [
    { label: 'New connection here', icon: 'add', run: () => openNewConnection(group) },
    { label: 'Rename group…', icon: 'edit', run: () => set(renamingGroup, { from: group, to: group }) },
    { label: 'Ungroup', icon: 'remove', run: act(() => renameGroup(group, '')) }
  ]
}
