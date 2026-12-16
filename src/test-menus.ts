// Right-click menus in the panel tests. `on*` right-clicks a node, a row, a cell, a field or a tab
// in the page and picks an item of the menu that opens, as a person does; the menu then selects
// what was clicked first, as it does in Orca. `choose` and `item` work on a menu's builder, to
// test what it lists in a given state (a disabled item's reason) without drawing it.
import { read } from './ui'
import { assert, type TestPanel } from './ui/testing'
import { tab } from './panel/collection-state'
import { itemNamed, type Menu, type MenuItem, type TableMenuTarget } from './panel/menu'
import { tableMenu } from './panel/results-menu'
import { columnKeys, tableColumns } from './panel/results-view'
import { selected } from './panel/state'

export const labels = (menu: Menu): string[] => menu.map((e) => (e === 'separator' ? '—' : e.label))

/** The item, which must be there. */
export function item(menu: Menu, label: string | RegExp): MenuItem {
  const found = itemNamed(menu, label)
  assert.ok(found, `"${label}" is in ${JSON.stringify(labels(menu))}`)
  return found
}

/** Runs an item of a built menu, which must be there and not greyed out. */
export async function choose(view: TestPanel, menu: Menu, label: string | RegExp): Promise<void> {
  const found = item(menu, label)
  assert.equal(found.disabled, undefined, `"${label}" can run`)
  await found.run()
  await view.settled()
}

/** Picks `label` in the menu a right click opened. */
async function pick(view: TestPanel, opened: unknown, label: string | RegExp): Promise<void> {
  assert.ok(opened, 'a menu opened')
  await view.chooseMenuItem(label)
  assert.equal(view.menu(), null, 'the menu closed')
}

const CONNECTIONS = { type: 'Tree', label: 'Connections' }

/** A node of the Connections tree: right-clicks it, then picks `label`. */
export async function onNode(view: TestPanel, key: string, label: string | RegExp): Promise<void> {
  if (view.valueOf({ type: 'Tabs' }) !== 'tree') await view.select({ type: 'Tabs' }, 'tree')
  await pick(view, await view.openMenu(CONNECTIONS, { item: key }), label)
}

/** The node selected in the Connections tree: right-clicks it, then picks `label`. */
export async function onSelected(view: TestPanel, label: string | RegExp): Promise<void> {
  const key = read(selected)
  assert.ok(key, 'a node is selected in the tree')
  await onNode(view, key, label)
}

/** The menu of a results Table cell, row or header in the tab `tabId`, as its builder makes it. */
export function tableMenuOf(tabId: string, target: TableMenuTarget): Menu {
  const { columns } = tableColumns(tab(tabId)!)
  return tableMenu(tabId, target, { columns, keys: columnKeys(columns) })
}

/** Shows the panel's tab `tabId` (selecting fails when it isn't open), so a right click lands in
 *  that tab's view. */
async function showTab(view: TestPanel, tabId: string): Promise<void> {
  if (view.valueOf({ type: 'Tabs' }) !== tabId) await view.select({ type: 'Tabs' }, tabId)
}

/** A results Table cell, row or header in the tab `tabId`: right-clicks it (a row outside the
 *  selection is selected first), then picks `label`. */
export async function onRow(view: TestPanel, tabId: string, target: TableMenuTarget, label: string | RegExp): Promise<void> {
  await showTab(view, tabId)
  const at = target.row !== undefined ? { row: target.row, ...(target.column !== undefined ? { column: target.column } : {}) } : { column: target.column! }
  await pick(view, await view.openMenu({ type: 'Table', label: 'Documents' }, at), label)
}

/** A document or field in the results' Tree view of the tab `tabId` (`r0`, `r0/status`). */
export async function onResultItem(view: TestPanel, tabId: string, key: string, label: string | RegExp): Promise<void> {
  await showTab(view, tabId)
  await pick(view, await view.openMenu({ type: 'Tree', label: 'Documents' }, { item: key }), label)
}

/** A field of the document open on its own in the tab `tabId` (`r0/status`). */
export async function onField(view: TestPanel, tabId: string, key: string, label: string | RegExp): Promise<void> {
  await showTab(view, tabId)
  await pick(view, await view.openMenu({ type: 'Tree', label: 'Fields' }, { item: key }), label)
}

/** A tab of the panel. */
export async function onTab(view: TestPanel, value: string, label: string | RegExp): Promise<void> {
  await pick(view, await view.openMenu({ type: 'Tabs' }, { tab: value }), label)
}
