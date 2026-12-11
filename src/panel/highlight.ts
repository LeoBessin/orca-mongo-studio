// Whether this panel's CodeView highlights code of any size. Orca's own stops at 50,000 characters
// and after a line over 1,000 (src/shared/code-chunks.ts), so documents are split across views;
// the HTML runtime (src/html/) highlights with CodeMirror, which has neither limit, and says so
// through ui.has('CodeView', 'highlightAll'), so one view holds them all.
import { ui } from 'orca'

export function highlightsWhole(): boolean {
  return ui.has('CodeView', 'highlightAll')
}
