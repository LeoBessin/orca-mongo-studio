// The right-click menu of the panel's tabs (see menu.ts): close a tab, the others, or those to its
// right, as each tab's own close button would. Connections always stays. Closing several leaves
// out the connection form, which may hold a connection being typed in.
import { read, set } from '../ui'
import { adminTabs, closeAdmin } from './admin-state'
import { closeTab, collTabs, tabOrder } from './collection-state'
import { tidy, type Menu } from './menu'
import { closeSettings, SETTINGS_TAB, settingsOpen } from './settings-state'
import { closeShell, SHELL_TAB, shellRun } from './shell-state'
import { closeForm, formDef, view } from './state'
import { closeTasks, TASKS_TAB, tasksOpen } from './tasks-state'

type Strip = { value: string; close: () => void; bulk: boolean }

/** The tabs in the order the strip shows them (panel.tsx), with how each closes. */
function stripTabs(): Strip[] {
  const tabs: Strip[] = [{ value: 'tree', close: () => undefined, bulk: false }]
  if (read(formDef)) tabs.push({ value: 'form', close: closeForm, bulk: false })
  // Import / export shows while it is the current tab; leaving it closes it.
  if (read(view) === 'transfer') tabs.push({ value: 'transfer', close: () => set(view, 'tree'), bulk: false })
  if (read(tasksOpen)) tabs.push({ value: TASKS_TAB, close: closeTasks, bulk: true })
  if (read(settingsOpen)) tabs.push({ value: SETTINGS_TAB, close: closeSettings, bulk: true })
  if (read(shellRun)) tabs.push({ value: SHELL_TAB, close: closeShell, bulk: true })
  for (const id of read(tabOrder)) {
    if (read(collTabs)[id]) tabs.push({ value: id, close: () => closeTab(id), bulk: true })
    else if (read(adminTabs)[id]) tabs.push({ value: id, close: () => closeAdmin(id), bulk: true })
  }
  return tabs
}

/** Closes `tabs` but `keep`. The tab on screen stays on screen when it isn't one of them;
 *  otherwise `keep` is shown. */
function closeAll(tabs: readonly Strip[], keep: string): void {
  const current = read(view)
  const closing = tabs.filter((t) => t.bulk && t.value !== keep)
  for (const t of closing) t.close()
  if (closing.some((t) => t.value === current)) set(view, keep)
}

export function tabMenu(value: string): Menu {
  const tabs = stripTabs()
  const at = tabs.findIndex((t) => t.value === value)
  const tab = tabs[at]
  if (!tab) return []
  const others = tabs.filter((t) => t.bulk && t.value !== value)
  const right = tabs.slice(at + 1).filter((t) => t.bulk)
  return tidy([
    { label: 'Close', icon: 'close', ...(value === 'tree' ? { disabled: 'Connections always stays open.' } : {}), run: tab.close },
    { label: 'Close others', icon: 'close', ...(others.length ? {} : { disabled: 'No other tab to close.' }), run: () => closeAll(others, value) },
    { label: 'Close tabs to the right', icon: 'close', ...(right.length ? {} : { disabled: 'No tab to the right to close.' }), run: () => closeAll(right, value) }
  ])
}
