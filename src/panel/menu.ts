// Right-click menus: what a menu lists, and how a view asks for one. Orca's components have no
// context menu, so this is the HTML runtime's addition to its Tree, Table and Tabs (src/html/
// menu.tsx draws it). A tree node's, a row's, a cell's and a field's actions are only there, with
// a hint under each view saying so. Views ask with `ui.has(component, 'menu')` because the panel
// tests mount them on Orca's own runtime, which has no menus and would drop the prop. The builders
// live by their feature (tree-menu.ts, results-menu.ts, tabs-menu.ts) and read the state when the
// menu opens, so tests open a menu by calling its builder and run its items.
import { plugin, ui, type IconName } from 'orca'

export type MenuItem = {
  label: string
  icon?: IconName
  /** Greyed out, not hidden; a string says why, as the item's tooltip. */
  disabled?: boolean | string
  /** Deletes or drops: drawn in the danger tone. It still asks first, as its button does. */
  danger?: boolean
  run: () => unknown
}
export type MenuEntry = MenuItem | 'separator'
export type Menu = MenuEntry[]

/** What a Table menu is for: a cell (row and column), a row, or a column header. */
export type TableMenuTarget = { row?: string; column?: string }

type MenuComponent = 'Tree' | 'Table' | 'Tabs'

/** The `menu` prop where the runtime draws menus, nothing elsewhere (Orca would drop it). Spread
 *  it into the component: `<Tree {...menuProp('Tree', (item) => …)} />`. */
export function menuProp<T>(component: MenuComponent, build: (target: T) => Menu): { menu?: (target: T) => Menu } {
  return ui.has(component, 'menu') ? { menu: build } : {}
}

/** Separators only between groups: none first, last or twice in a row. */
export function tidy(entries: readonly (MenuEntry | null | undefined | false)[]): Menu {
  const out: Menu = []
  for (const e of entries) {
    if (!e) continue
    if (e === 'separator' && (out.length === 0 || out.at(-1) === 'separator')) continue
    out.push(e)
  }
  while (out.at(-1) === 'separator') out.pop()
  return out
}

/** Whether an item can run: not greyed out. */
export function enabled(e: MenuEntry): e is MenuItem {
  return e !== 'separator' && !e.disabled
}

/** Finds an item by its label, for tests and for runs by name. */
export function itemNamed(menu: Menu, label: string | RegExp): MenuItem | undefined {
  return menu.find((e): e is MenuItem => e !== 'separator' && (typeof label === 'string' ? e.label === label : label.test(e.label)))
}

/** Puts text on the system clipboard (the worker writes it). */
export function copyText(text: string): Promise<null> {
  return plugin.request('clipboard.copyText', { text })
}
