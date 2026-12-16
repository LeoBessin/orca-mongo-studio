// Right-click menus on a query's results (see menu.ts): a Table cell, row or column header, a
// document or field of the Tree view, and a field of a document opened on its own. They list what
// the buttons under the results already do (results-view.tsx, document-view.tsx), and copying,
// filtering by and adding to the Query Builder the value right-clicked. A row's menu acts on every
// selected row; writes ask first exactly as their buttons do.
import { bsonType, hasTruncated, toShellInline, valueAt, type JsonObject, type JsonValue } from '../shared/ejson-view'
import { filterablePath, filterForValues, filterFromRows, projectionKeeps, readCell, type Unreadable } from '../shared/table-filter'
import { isReadOnly } from './admin-state'
import {
  activeHeaderSort,
  addField,
  addValuesToQuery,
  askDelete,
  askDeleteIds,
  builderField,
  canFilterBySelection,
  canOpenDocuments,
  canUpdateMany,
  change,
  clearHeaderSort,
  closeDocument,
  cloneDocument,
  copyAsJson,
  editDocument,
  editField,
  filterBySelection,
  openDocument,
  openDocumentTab,
  openUpdateMany,
  parseTreeKey,
  rowKeys,
  say,
  selectedDocs,
  setResultView,
  sortBy,
  tab,
  treeKey,
  type CollTab,
  type Path
} from './collection-state'
import { copyToClipboard } from './data-state'
import { guardAt } from './guard'
import { copyText, tidy, type Menu, type MenuEntry, type TableMenuTarget } from './menu'
import type { ResultColumn } from './results-view'

// Errors from the menu show under the results, as their buttons' do.
const guard = guardAt('results')

/** Why a tab's documents can't be changed, or nothing when they can. */
export function writeBlock(t: CollTab): string | undefined {
  if (isReadOnly(t.ns.connectionId)) return 'This connection is read only.'
  if (t.shell) return 'Shell results are read only: open the collection to edit its documents.'
  if (t.agg) return 'Pipeline results are read only: open the collection to edit its documents.'
  if (t.kind === 'view') return "A view's documents can't be edited."
  return t.readOnly ? 'These documents are read only here.' : undefined
}

/** A value as text to paste: a string as it is, anything else in shell syntax. */
export function valueText(v: JsonValue): string {
  return typeof v === 'string' ? v : toShellInline(v)
}

/** A field's dotted path, array places included (`items.0.sku`). */
export function pathText(path: Path): string {
  return path.map(String).join('.')
}

function copyItem(t: CollTab, label: string, text: string | undefined, why: string | undefined, done: string): MenuEntry {
  const disabled = why ?? (text ? undefined : 'There is nothing to copy.')
  return {
    label,
    icon: 'copy',
    ...(disabled ? { disabled } : {}),
    run: guard(t.id, async () => {
      await copyText(text!)
      say(t.id, 'success', done, 'results')
    })
  }
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

/** Filter by a value (replacing the filter or added to it) and Add to Query Builder. `built` is
 *  the filter those values make, or why there is none. `builder` says why the values can't go in
 *  the Query Builder either (one cut short can: it becomes "exists"), and `before` runs first. */
function filterItems(
  t: CollTab,
  built: { filter?: JsonObject; error?: string },
  field: string,
  values: readonly JsonValue[],
  distinct: number,
  { builder, before }: { builder?: string | undefined; before?: (() => void) | undefined } = {}
): MenuEntry[] {
  const why = canFilterBySelection(t) ? undefined : 'Only a collection’s own query has a filter: these results come from a script or a pipeline.'
  const disabled = why ?? built.error
  const builderBlock = why ?? builder ?? (field ? undefined : 'This field has no name the Query Builder can use.')
  const filter = built.filter
  const several = distinct > 1
  return [
    {
      label: several ? `Filter by these ${distinct} values` : 'Filter by this value',
      icon: 'filter',
      ...(disabled ? { disabled } : {}),
      run: guard(t.id, () => {
        before?.()
        return filterBySelection(t.id, filter!, 'replace')
      })
    },
    {
      label: several ? `Add these ${distinct} values to the filter` : 'Add to the filter',
      icon: 'add',
      ...(disabled ? { disabled } : {}),
      run: guard(t.id, () => {
        before?.()
        return filterBySelection(t.id, filter!, 'merge')
      })
    },
    {
      label: several ? `Add these ${distinct} values to the Query Builder` : 'Add to the Query Builder',
      icon: 'filter',
      ...(builderBlock ? { disabled: builderBlock } : {}),
      run: () => {
        before?.()
        addValuesToQuery(t.id, field, values)
      }
    }
  ]
}

function distinctCount(values: readonly JsonValue[]): number {
  return new Set(values.map((v) => JSON.stringify(v))).size
}

// ---- Table ----

/** Which columns the table draws, by key, and the field each one shows. */
export type TableColumns = { columns: readonly ResultColumn[]; keys: readonly string[] }

/** The menu of a Table cell (row and column), row, or column header. */
export function tableMenu(id: string, target: TableMenuTarget, cols: TableColumns): Menu {
  const t = tab(id)
  const docs = t?.page?.docs
  if (!t || !docs) return []
  const at = target.column === undefined ? -1 : cols.keys.indexOf(target.column)
  const column = at >= 0 ? cols.columns[at] : undefined
  if (target.row === undefined) return column ? headerMenu(t, column) : []
  const keys = rowKeys(docs)
  const index = keys.indexOf(target.row)
  if (index < 0) return []
  // The Table selected the row if it wasn't; a row outside the selection is on its own.
  const rows = t.selectedRows.includes(target.row) ? selectedDocs(t) : [docs[index]!]
  return tidy([...(column ? cellItems(t, rows, column) : []), 'separator', ...rowItems(t, rows)])
}

function cellItems(t: CollTab, rows: JsonObject[], column: ResultColumn): MenuEntry[] {
  // What the page shows, read as Filter by reads it: a row too big to show, or a key of a
  // sub-document that is an array or cut short there, has no value to copy or match.
  const reads = rows.map((d) => readCell(d, column))
  const unreadable = reads.find((r): r is Unreadable => 'error' in r)
  const values = reads.map((r) => ('error' in r ? null : (r.value ?? null)))
  const n = distinctCount(values)
  const name = column.name || '(empty name)'
  const one = rows.length === 1 ? reads[0]! : undefined
  const copy = one ? copyItem(t, 'Copy value', 'error' in one || one.value === undefined ? undefined : valueText(one.value), copyBlock(one, name), `Copied the value of ${name}.`) : null
  const projected = projectionKeeps(t.spec?.projection, column.name) ? undefined : `The projection changes ${name}, so the value shown is not the one stored.`
  const named = filterablePath(column)
  const built = projected ? { error: projected } : named ? filterFromRows(rows, [column]) : { error: `${name} can't be named in a filter.` }
  return [
    editCellItem(t, rows, column),
    'separator',
    copy,
    ...filterItems(t, built, named ? column.name : '', values, n, { builder: projected ?? unreadable?.error }),
    'separator',
    ...columnItems(t, column)
  ].filter((e): e is MenuEntry => e !== null)
}

/** Why a cell's value can't be copied: not readable here, missing, or cut short. */
function copyBlock(read: { value: JsonValue | undefined } | Unreadable, name: string): string | undefined {
  if ('error' in read) return read.error
  if (read.value === undefined) return `This document has no ${name}.`
  return hasTruncated(read.value) ? 'This value is cut short here: open the document to copy it whole.' : undefined
}

/** Edit field, for the field a cell shows in one row: the whole document is read first, so a
 *  value cut short here is edited whole. */
function editCellItem(t: CollTab, rows: JsonObject[], column: ResultColumn): MenuEntry | null {
  const doc = rows.length === 1 ? rows[0]! : undefined
  if (!doc) return null
  const path = column.sub === undefined ? [column.field] : [column.field, column.sub]
  const name = column.name || '(empty name)'
  // A row too big to show, or a sub-document cut short, is read whole before editing; a key of a
  // sub-document that is an array here names no single field.
  const read = readCell(doc, column)
  const why =
    writeBlock(t) ??
    (!('_id' in doc)
      ? "Documents without an _id (from a projection or a view) can't be edited here."
      : column.field === '_id'
        ? "A document's _id can't be changed."
        : path.some((p) => p === '' || p.length > 1000)
          ? `${name} can't be edited here: edit the whole document.`
          : 'error' in read
            ? read.why === 'array'
              ? `${column.field} is an array in this document: edit it in the Tree view.`
              : undefined
            : read.value === undefined
              ? `This document has no ${name}: Add field adds one.`
              : undefined)
  return { label: 'Edit field', icon: 'edit', ...(why ? { disabled: why } : {}), run: guard(t.id, () => editField(t.id, doc._id!, path)) }
}

function rowItems(t: CollTab, docs: JsonObject[]): MenuEntry[] {
  const one = docs.length === 1 ? docs[0]! : undefined
  const hasId = docs.every((d) => '_id' in d)
  const block = writeBlock(t) ?? (hasId ? undefined : "Documents without an _id (from a projection or a view) can't be edited here.")
  const open = one && '_id' in one && canOpenDocuments(t) ? one._id! : undefined
  const entries: (MenuEntry | null)[] = [
    open !== undefined ? { label: 'Open', icon: 'expand', run: guard(t.id, () => openDocument(t.id, open)) } : null,
    open !== undefined ? { label: 'Open in a tab', icon: 'file-text', run: guard(t.id, () => openDocumentTab(t.id, open)) } : null,
    one
      ? {
          label: 'Show in Tree',
          icon: 'search',
          run: () => {
            const key = treeKey(t.page!.docs.indexOf(one), [])
            setResultView(t.id, 'tree', { treeExpanded: [key], treeSelected: key })
          }
        }
      : null,
    'separator',
    one ? { label: 'Edit document', icon: 'edit', ...(block ? { disabled: block } : {}), run: guard(t.id, () => editDocument(t.id, one._id!)) } : null,
    one ? { label: 'Add field', icon: 'add', ...(block ? { disabled: block } : {}), run: () => addField(t.id, one._id!) } : null,
    one ? { label: 'Clone', icon: 'copy', ...(block ? { disabled: block } : {}), run: guard(t.id, () => cloneDocument(t.id, one._id!)) } : null,
    // The tab itself doesn't know its connection is read only (the view marks it when drawing).
    !one && canUpdateMany(t) && hasId ? { label: `Update ${docs.length}`, icon: 'edit', ...(block ? { disabled: block } : {}), run: () => openUpdateMany(t.id, 'selection') } : null,
    {
      label: one ? 'Delete document' : `Delete ${plural(docs.length, 'document')}`,
      icon: 'delete',
      danger: true,
      ...(block ? { disabled: block } : {}),
      run: guard(t.id, () => askDelete(t.id))
    },
    'separator',
    { label: one ? 'Copy as JSON' : `Copy ${plural(docs.length, 'document')} as JSON`, icon: 'copy', run: guard(t.id, () => copyAsJson(t.id, docs)) },
    // A paste reads the documents again from the collection by _id: a script's or a pipeline's
    // results aren't its documents.
    hasId && canOpenDocuments(t)
      ? {
          label: 'Copy, to paste into another collection',
          icon: 'copy',
          run: () => {
            copyToClipboard({ kind: 'documents', ns: t.ns, ids: docs.map((d) => d._id!) })
            say(t.id, 'neutral', `Copied ${plural(docs.length, 'document')}. Select a collection or database in the tree and press Paste.`, 'results')
          }
        }
      : null
  ]
  return entries.filter((e): e is MenuEntry => e !== null)
}

function headerMenu(t: CollTab, column: ResultColumn): Menu {
  const sort = activeHeaderSort(t)
  const sorted = sort && sort.field === column.field && sort.sub === column.sub ? sort.direction : undefined
  const name = column.name || '(empty name)'
  return tidy([
    { label: 'Sort ascending', icon: 'collapse', ...(sorted === 'asc' ? { disabled: `Already sorted by ${name}, ascending.` } : {}), run: () => sortBy(t.id, column, 'asc') },
    { label: 'Sort descending', icon: 'expand', ...(sorted === 'desc' ? { disabled: `Already sorted by ${name}, descending.` } : {}), run: () => sortBy(t.id, column, 'desc') },
    sort ? { label: 'Result order', icon: 'refresh', run: () => clearHeaderSort(t.id) } : null,
    'separator',
    ...columnItems(t, column),
    copyItem(t, 'Copy the field name', column.name, undefined, `Copied ${name}.`)
  ])
}

/** A sub-document's column shown as its keys' columns, or back as one: in the header's menu, and
 *  in a cell's, which the keyboard reaches. */
function columnItems(t: CollTab, column: ResultColumn): MenuEntry[] {
  const docs = t.page?.docs ?? []
  const field = column.field
  if (t.flattened.includes(field)) {
    return [{ label: `Show ${field || '(empty name)'} as one column`, icon: 'layers', run: () => change(t.id, (x) => ({ flattened: x.flattened.filter((f) => f !== field) })) }]
  }
  const isObject = column.sub === undefined && docs.some((d) => d[field] !== undefined && bsonType(d[field]!) === 'object')
  if (!isObject || field === '' || field.length > 1000) return []
  return [{ label: `Show ${column.name} as columns`, icon: 'layers', run: () => change(t.id, (x) => ({ flattened: [...x.flattened, field] })) }]
}

// ---- Tree ----

/** Whether a path can be written in a filter: a dot or a leading `$` in a name would read as a
 *  path or an operator, and an empty name can't be written. */
function filterable(path: Path): boolean {
  return path.every((p) => typeof p === 'number' || (p !== '' && !p.includes('.') && !p.startsWith('$')))
}

/** A field's copy, filter and Query Builder items. In a document tab, which has no query, only the
 *  copies. Array places are left out of the filter, so it matches the value in any element. A
 *  document opened over the results (`opened`) covers the query and the results, so filtering
 *  from it goes back to them first, to show what it did. */
function fieldItems(t: CollTab, path: Path, value: JsonValue, opened = false): MenuEntry[] {
  const copies: MenuEntry[] = [
    copyItem(t, 'Copy value', valueText(value), hasTruncated(value) ? 'This value is cut short here: open the document to copy it whole.' : undefined, `Copied the value of ${pathText(path)}.`),
    copyItem(t, 'Copy path', pathText(path), undefined, `Copied ${pathText(path)}.`)
  ]
  if (t.docTab) return copies
  const field = builderField(path)
  const projected = projectionKeeps(t.spec?.projection, field) ? undefined : `The projection changes ${field}, so the value shown is not the one stored.`
  const built = projected ? { error: projected } : filterable(path) && field ? filterForValues(field, [value]) : { error: `${pathText(path)} can't be named in a filter.` }
  return [...copies, 'separator', ...filterItems(t, built, filterable(path) ? field : '', [value], 1, { builder: projected, before: opened ? () => closeDocument(t.id) : undefined })]
}

/** The menu of a document or a field in the Tree view of the results. */
export function resultTreeMenu(id: string, key: string): Menu {
  const t = tab(id)
  if (!t?.page) return []
  const { row, path } = parseTreeKey(key)
  const doc = t.page.docs[row]
  if (!doc) return []
  const block = writeBlock(t) ?? ('_id' in doc ? undefined : "Documents without an _id (from a projection or a view) can't be edited here.")
  if (path.length) {
    const value = valueAt(doc, path)
    if (value === undefined) return []
    return tidy([
      { label: 'Edit field', icon: 'edit', ...(block ? { disabled: block } : path[0] === '_id' ? { disabled: "A document's _id can't be changed." } : {}), run: guard(t.id, () => editField(t.id, doc._id!, path)) },
      'separator',
      ...fieldItems(t, path, value)
    ])
  }
  const open = '_id' in doc && canOpenDocuments(t) ? doc._id! : undefined
  return tidy([
    open !== undefined ? { label: 'Open', icon: 'expand', run: guard(t.id, () => openDocument(t.id, open)) } : null,
    open !== undefined ? { label: 'Open in a tab', icon: 'file-text', run: guard(t.id, () => openDocumentTab(t.id, open)) } : null,
    'separator',
    { label: 'Edit document', icon: 'edit', ...(block ? { disabled: block } : {}), run: guard(t.id, () => editDocument(t.id, doc._id!)) },
    { label: 'Add field', icon: 'add', ...(block ? { disabled: block } : {}), run: () => addField(t.id, doc._id!) },
    { label: 'Clone', icon: 'copy', ...(block ? { disabled: block } : {}), run: guard(t.id, () => cloneDocument(t.id, doc._id!)) },
    { label: 'Delete document', icon: 'delete', danger: true, ...(block ? { disabled: block } : {}), run: guard(t.id, () => askDeleteIds(t.id, [doc._id!])) },
    'separator',
    { label: 'Copy as JSON', icon: 'copy', run: guard(t.id, () => copyAsJson(t.id, [doc])) }
  ])
}

/** The menu of a field of a document opened on its own (over the results, or in its tab). */
export function documentTreeMenu(id: string, key: string): Menu {
  const t = tab(id)
  const f = t?.focus
  if (!t || !f?.doc) return []
  const { path } = parseTreeKey(key)
  const value = path.length ? valueAt(f.doc, path) : undefined
  if (value === undefined) return []
  const block = writeBlock(t)
  return tidy([
    { label: 'Edit field', icon: 'edit', ...(block ? { disabled: block } : path[0] === '_id' ? { disabled: "A document's _id can't be changed." } : {}), run: guard(t.id, () => editField(t.id, f.id, path)) },
    'separator',
    ...fieldItems(t, path, value, true)
  ])
}
