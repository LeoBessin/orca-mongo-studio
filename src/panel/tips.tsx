// How to use the tree, the results and a document, as a Tip under them: the keys and a few words
// each, instead of a sentence nobody reads. Got it puts a tip away for good (kept in the
// plugin's storage, so every panel follows); Settings brings them all back.
import { atom, read, Tip, update, type TipLine, type UiNode } from '../ui'

export type TipId = 'connections' | 'table' | 'results-tree' | 'document'

export const dismissedTips = atom<string[]>('mongo-studio.dismissedTips', [], { persist: 'storage' })

/** The tips put away; storage keeps what was written, so anything else counts as none. */
export function dismissed(): string[] {
  const v = read(dismissedTips)
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

export function dismissTip(id: TipId): void {
  update(dismissedTips, () => [...new Set([...dismissed(), id])])
}

export function showTipsAgain(): void {
  update(dismissedTips, () => [])
}

/** The key that adds a row to a selection, as the Table reads it. */
const MOD = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac') ? '⌘' : 'Ctrl'
const RIGHT_CLICK = [['Right-click']] as const
const OPEN = [['Enter'], ['Double-click']] as const
const SEVERAL: TipLine = { keys: [[MOD, 'click'], ['Shift', 'click']], does: 'Select several rows: the menu then acts on all of them.' }

export function TipView({ id, title, lines }: { id: TipId; title: string; lines: readonly TipLine[] }): UiNode {
  if (dismissed().includes(id)) return null
  return <Tip id={id} label={title} title={title} lines={lines} onDismiss={() => dismissTip(id)} />
}

export function ConnectionsTip(): UiNode {
  return (
    <TipView
      id="connections"
      title="Everything is in the right-click menu"
      lines={[
        { keys: [['Right-click'], ['Shift', 'F10']], does: 'A connection, database or collection: everything it can do.' },
        { keys: [['Enter']], does: 'Connect, or open a collection.' }
      ]}
    />
  )
}

/** The Table's: what its menus and Enter do, which depends on what the tab can do. */
export function TableTip({ writable, filterable }: { writable: boolean; filterable: boolean }): UiNode {
  const lines: TipLine[] = writable
    ? [{ keys: RIGHT_CLICK, does: 'A row or a cell: open, edit, clone or delete it, or filter by its value.' }, SEVERAL, { keys: OPEN, does: 'Edit the document, in a tab of its own.' }]
    : filterable
      ? [{ keys: RIGHT_CLICK, does: 'A row to open it, a cell to filter by its value.' }, SEVERAL, { keys: OPEN, does: 'Open the document, in a tab of its own.' }]
      : [{ keys: RIGHT_CLICK, does: 'A row to copy it, or show it in the Tree view.' }, { keys: OPEN, does: 'Show the document in the Tree view.' }]
  return <TipView id="table" title="Right-click a row or a cell" lines={lines} />
}

export function ResultsTreeTip({ writable, filterable }: { writable: boolean; filterable: boolean }): UiNode {
  const lines: TipLine[] = writable
    ? [
        { keys: RIGHT_CLICK, does: 'A field: edit, copy or filter by it. A document: open, edit, clone or delete it.' },
        { keys: [['Enter']], does: 'Edit the field or the document.' }
      ]
    : [{ keys: RIGHT_CLICK, does: filterable ? 'A field: copy or filter by it. A document: open it.' : 'A field or a document: copy it.' }]
  return <TipView id="results-tree" title="Right-click a field or a document" lines={lines} />
}

export function DocumentTip({ writable }: { writable: boolean }): UiNode {
  const lines: TipLine[] = writable
    ? [{ keys: RIGHT_CLICK, does: 'A field: edit it, or copy its value or path.' }, { keys: [['Enter']], does: 'Edit the field.' }]
    : [{ keys: RIGHT_CLICK, does: 'A field: copy its value or path.' }]
  return <TipView id="document" title="Right-click a field" lines={lines} />
}
