// Mongo Studio's right-sidebar panel. Connections, the connection editor, import/export and each
// open collection are tabs, and so is each administration view (collection, database, users,
// server, schema). Written for Orca's components panel; the HTML runtime in src/html/ draws it
// until Orca's components offer what it needs, from Orca's theme, so every Orca theme applies.
import { Box, plugin, read, set, Tab, Tabs, type IconName, type OrcaNode, type PanelContext } from 'orca'
import { collTabs, resetQueryModeRun, tabOrder } from './panel/collection-state'
import { adminTabs } from './panel/admin-state'
import { ADMIN_ICONS, AdminTabView } from './panel/admin-view'
import { AggregationTab } from './panel/aggregate-view'
import { CollectionTab } from './panel/collection-view'
import { ConnectionForm } from './panel/connection-form'
import {
  connections,
  errorText,
  inTab,
  STUDIO_TAB,
  expanded,
  formDef,
  formIsNew,
  notice,
  oidc,
  openNewConnection,
  refreshExport,
  refreshState,
  selected,
  setConnections,
  view,
  type View
} from './panel/state'
import { restoreLayout, resetLayoutRun, scheduleLayoutSave } from './panel/layout-state'
import { TransferView } from './panel/transfer-view'
import { StudioTabButton, studioButtonInTabs } from './panel/studio-tab'
import { loadLatestRun, SHELL_TAB, shellRun, showRun } from './panel/shell-state'
import { ShellTab } from './panel/shell-view'
import { TreeView } from './panel/tree-view'
import { openTasks, setTasks, TASKS_TAB, tasksOpen } from './panel/tasks-state'
import { TasksView } from './panel/tasks-view'
import { loadSettings, openSettings, SETTINGS_TAB, settingsOpen } from './panel/settings-state'
import { SettingsView } from './panel/settings-view'
import { menuProp } from './panel/menu'
import { tabMenu } from './panel/tabs-menu'

export function setup(ctx: PanelContext): void {
  set(inTab, ctx.panel.id === STUDIO_TAB)
  resetLayoutRun()
  resetQueryModeRun()
  ctx.subscriptions.push(
    plugin.on('connections.changed', (state) => setConnections(state)),
    plugin.on('ui.navigate', ({ view: target }) => {
      if (target === 'new') openNewConnection()
      else if (target === 'tasks') openTasks()
      else if (target === 'settings') openSettings()
      else if (target === 'shell') {
        if (read(shellRun)) set(view, SHELL_TAB)
      }
      else if (target === 'import' || target === 'export') {
        set(view, 'transfer')
        void refreshExport()
      } else set(view, 'tree')
    }),
    plugin.on('oidc.signIn', (payload) => set(oidc, payload)),
    plugin.on('oidc.done', () => set(oidc, null)),
    plugin.on('shell.results', (run) => void showRun(run, true)),
    plugin.on('tasks.changed', (state) => setTasks(state))
  )
  void loadLatestRun()
  // Orca ends the panel's run on every switch to another sidebar tab; this brings back what was
  // open. It waits for the connections' state, to know which ones are still open, and for the
  // settings, which say how tabs start.
  const listening = loadSettings()
  ctx.subscriptions.push({ dispose: () => void listening.then((l) => l.dispose()) })
  Promise.all([refreshState(), listening])
    .catch((error) => set(notice, { tone: 'danger', text: `Mongo Studio could not start: ${errorText(error)}` }))
    .finally(() => void restoreLayout())
}

function changeView(next: string): void {
  const v: View = next
  set(view, v)
  if (v === 'transfer') void refreshExport()
}

/** The fullscreen button at the right of the tab strip, where Tabs take `actions` (the HTML
 *  runtime's own glyph name; Orca's icon set has none). */
function tabActions(): { actions?: OrcaNode } {
  return studioButtonInTabs() ? { actions: <StudioTabButton icon={'fullscreen' as IconName} /> } : {}
}

const TAB_ICONS: Record<string, IconName> = { view: 'filter', timeseries: 'activity' }

export default function Panel(): OrcaNode {
  const current = read(view)
  const def = read(formDef)
  // Read so that opening or selecting in the tree, and connecting, also save the layout.
  read(expanded)
  read(selected)
  read(connections)
  scheduleLayoutSave()
  return (
    <Tabs label="Mongo Studio" value={current} onChange={changeView} {...tabActions()} {...menuProp<{ value: string }>('Tabs', ({ value }) => tabMenu(value))}>
      <Tab value="tree" label="Connections" icon="database">
        <TreeView />
      </Tab>
      {def ? (
        <Tab value="form" label={read(formIsNew) ? 'New connection' : def.name || 'Connection'} icon="edit">
          <ConnectionForm />
        </Tab>
      ) : null}
      {current === 'transfer' ? (
        <Tab value="transfer" label="Import / export" icon="upload">
          <TransferView />
        </Tab>
      ) : null}
      {read(tasksOpen) ? (
        <Tab value={TASKS_TAB} label="Tasks" icon="rocket">
          <TasksView />
        </Tab>
      ) : null}
      {read(settingsOpen) ? (
        <Tab value={SETTINGS_TAB} label="Settings" icon="settings">
          <SettingsView />
        </Tab>
      ) : null}
      {read(shellRun) ? (
        <Tab value={SHELL_TAB} label="Shell" icon="terminal">
          <ShellTab />
        </Tab>
      ) : null}
      {read(tabOrder).map((id) => {
        const t = read(collTabs)[id]
        if (t) {
          return (
            <Tab key={id} value={id} label={t.title} icon={t.agg ? 'layers' : TAB_ICONS[t.kind] ?? 'file-text'}>
              {t.agg ? <AggregationTab id={id} /> : <CollectionTab id={id} />}
            </Tab>
          )
        }
        const a = read(adminTabs)[id]
        return a ? (
          <Tab key={id} value={id} label={a.title} icon={ADMIN_ICONS[a.kind]}>
            <AdminTabView id={id} />
          </Tab>
        ) : null
      })}
    </Tabs>
  )
}
