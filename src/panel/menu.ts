// Right-click menus: the builders live by their feature (tree-menu.ts, results-menu.ts,
// tabs-menu.ts) and read the state when the menu opens; src/ui/menu.tsx draws them. A tree
// node's, a row's, a cell's and a field's actions are only there, with a hint under each view
// saying so.
import { plugin } from '../ui'

export { enabled, itemNamed, tidy, type Menu, type MenuEntry, type MenuItem, type TableMenuTarget } from '../ui'

/** Puts text on the system clipboard (the worker writes it). */
export function copyText(text: string): Promise<null> {
  return plugin.request('clipboard.copyText', { text })
}
