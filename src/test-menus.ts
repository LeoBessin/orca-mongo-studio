// Right-click menus in the panel tests. The tests mount the views on Orca's own runtime, which
// draws no menus (see src/panel/menu.ts), so a test opens one by calling its builder, as the HTML
// runtime does on a right click, after selecting what was clicked as the runtime does; an item
// then runs as a click on it would, and the panel settles.
import { read } from 'orca'
import { assert, type TestPanel } from 'orca/testing'
import { tab } from './panel/collection-state'
import { itemNamed, type Menu, type MenuItem, type TableMenuTarget } from './panel/menu'
import { documentTreeMenu, resultTreeMenu, tableMenu } from './panel/results-menu'
import { columnKeys, tableColumns } from './panel/results-view'
import { tabMenu } from './panel/tabs-menu'
import { selected } from './panel/state'
import { nodeMenu } from './panel/tree-menu'

export const labels = (menu: Menu): string[] => menu.map((e) => (e === 'separator' ? '—' : e.label))

/** The item, which must be there. */
export function item(menu: Menu, label: string | RegExp): MenuItem {
  const found = itemNamed(menu, label)
  assert.ok(found, `"${label}" is in ${JSON.stringify(labels(menu))}`)
  return found
}

/** Runs an item, which must be there and not greyed out. */
export async function choose(view: TestPanel, menu: Menu, label: string | RegExp): Promise<void> {
  const found = item(menu, label)
  assert.equal(found.disabled, undefined, `"${label}" can run`)
  await found.run()
  await view.settled()
}

const CONNECTIONS = { type: 'Tree', label: 'Connections' }

/** A node of the Connections tree: selects it, then runs `label` from its menu. */
export async function onNode(view: TestPanel, key: string, label: string | RegExp): Promise<void> {
  if (view.valueOf({ type: 'Tabs' }) !== 'tree') await view.select({ type: 'Tabs' }, 'tree')
  await view.selectItem(CONNECTIONS, key)
  await choose(view, nodeMenu(key), label)
}

/** The node selected in the Connections tree: runs `label` from its menu. */
export async function onSelected(view: TestPanel, label: string | RegExp): Promise<void> {
  const key = read(selected)
  assert.ok(key, 'a node is selected in the tree')
  if (view.valueOf({ type: 'Tabs' }) !== 'tree') await view.select({ type: 'Tabs' }, 'tree')
  await choose(view, nodeMenu(key), label)
}

/** The menu of a results Table cell, row or header, in the tab `tabId`. */
export function tableMenuOf(tabId: string, target: TableMenuTarget): Menu {
  const { columns } = tableColumns(tab(tabId)!)
  return tableMenu(tabId, target, { columns, keys: columnKeys(columns) })
}

/** A results Table cell, row or header: a row outside the selection is selected first, as a right
 *  click does; then runs `label` from its menu. */
export async function onRow(view: TestPanel, tabId: string, target: TableMenuTarget, label: string | RegExp): Promise<void> {
  const row = target.row
  if (row !== undefined && !tab(tabId)!.selectedRows.includes(row)) await view.selectRows({ type: 'Table', label: 'Documents' }, [row])
  await choose(view, tableMenuOf(tabId, target), label)
}

/** A document or field in the results' Tree view (`r0`, `r0/status`). */
export async function onResultItem(view: TestPanel, tabId: string, key: string, label: string | RegExp): Promise<void> {
  await choose(view, resultTreeMenu(tabId, key), label)
}

/** A field of the document open on its own (`r0/status`). */
export async function onField(view: TestPanel, tabId: string, key: string, label: string | RegExp): Promise<void> {
  await choose(view, documentTreeMenu(tabId, key), label)
}

/** A tab of the panel. */
export async function onTab(view: TestPanel, value: string, label: string | RegExp): Promise<void> {
  await choose(view, tabMenu(value), label)
}
