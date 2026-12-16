// Collection tabs: each open collection, view or time-series collection is a tab with its own
// query bar, results, editors, Query Builder and history. All tabs live in one atom, changed
// immutably through `change(id, ...)`, so a tab's state survives switching between tabs.
import { atom, plugin, read, set, update } from '../ui'
import type { AggOptions, CopyItem, CountResult, ExplainResult, Namespace, PreviewResult, QueryLibrary, QueryPage, QuerySpec, QueryText, SavedPipeline, UpdatePreview } from '../protocol'
import type { ExplainVerbosity } from '../shared/explain'
import { hasWriteStage, type StageDraft } from '../shared/pipeline'
import { bsonType, fieldPaths, hasTruncated, idKey, isObject, toJsonText, toShell, toShellInline, valueAt, type JsonObject, type JsonValue } from '../shared/ejson-view'
import { draftFromValue, valueFromDraft, type FieldDraft } from '../shared/field-edit'
import { builderToFilter, emptyGroup, filterToBuilder, newCondition, type BuilderProblem, type Group } from '../shared/query-builder'
import { fitsHost, QUERY_TEXT_MAX } from '../shared/host-size'
import { nodeTarget, type NodeKind } from '../shared/nodes'
import { parseShell, parseShellDocument, shellProblem, ShellParseError } from '../shared/shell-parse'
import { isShellStatement, type StatementRead } from '../shared/shell-call'
import { queryStatement } from '../shared/query-statement'
import { formatQuery } from '../shared/query-format'
import { mergeFilterText } from '../shared/table-filter'
import { sortedOrder, type SortDirection } from '../shared/table-sort'
import { parseUpdateText, scopeIsEverything, type UpdateScope, type UpdateSpec } from '../shared/update-spec'
import { DEFAULT_PAGE_SIZE, DOC_VIEW_KEYS, PAGE_SIZES, RESULT_VIEW_KEYS, startValue, type DocView, type PageSize, type ResultView } from '../shared/settings'
import { followJob, type JobBox } from './data-state'
import { settings, startRelaxed } from './settings-state'
import { errorText, nodeIndex, view } from './state'

export type { DocView, ResultView }
export type QueryField = keyof QueryText
export type Path = (string | number)[]

export type FieldEditor = {
  kind: 'field'
  id: JsonValue
  path: Path
  /** The value as saved, to tell whether the draft changed it. */
  original: JsonValue | undefined
  draft: FieldDraft
  error?: string
  saving?: boolean
  /** The field is new (Add field): its name is typed in. */
  adding?: boolean
  newName?: string
}
export type DocEditor = {
  kind: 'doc'
  mode: 'edit' | 'insert' | 'clone'
  id?: JsonValue
  syntax: 'shell' | 'ejson'
  text: string
  /** The text as it was when Save (or a syntax switch) found it doesn't parse: its problem shows
   *  even when checking as you type is off, or only says the text is unfinished. */
  checked?: string
  /** Why the syntax couldn't be switched, under the Syntax choice. */
  switchError?: string
  /** Why the document wasn't saved. */
  error?: string
  saving?: boolean
}
export type Editor = FieldEditor | DocEditor
/** Where a tab shows a notice: next to what it is about. `top` is under the tab's Run toolbar,
 *  for the query or pipeline and the tab itself; `results` under the results and their actions
 *  (saving, deleting, copying documents); the others inside their own section. */
export type NoticeAt = 'top' | 'builder' | 'results' | 'library' | 'view'
export type TabNotice = { tone: 'success' | 'danger' | 'neutral'; text: string; at?: NoticeAt }

/** One document, read whole from the server: a document tab's whole content. */
export type DocFocus = {
  id: JsonValue
  doc?: JsonObject
  loading: boolean
  error?: string
  /** It was deleted from here: there is nothing left to show. */
  deleted?: boolean
  view: DocView
  relaxed: boolean
  /** Long strings shown whole in the JSON and Shell views, instead of shortened. */
  fullValues?: boolean
  expanded: string[]
  selected?: string
}

/** A tab's explain plan: the section under the query or pipeline. */
export type ExplainState = {
  open: boolean
  verbosity: ExplainVerbosity
  loading: boolean
  result?: ExplainResult
  error?: string
  mode: 'visual' | 'raw'
  expanded: string[]
  selected?: string
  /** Bumped by each explain, so a slow answer to an older one is dropped. */
  token: number
}

export type AggPreview = {
  stageId: string
  loading: boolean
  result?: PreviewResult
  error?: string
  note?: string
  token: number
}

/** An aggregation tab: the pipeline being built, and what its last run used. */
export type AggState = {
  stages: StageDraft[]
  selected?: string
  /** Parse errors by stage id. */
  errors: Record<string, string>
  previewSize: number
  previewSide: 'input' | 'output'
  preview?: AggPreview
  allowDiskUse: boolean
  textMode: boolean
  text: string
  textError?: string
  /** The pipeline as last run: paging and counting use it, not what is typed now. */
  ran?: { pipeline: JsonObject[]; options: AggOptions }
  /** A pipeline that writes, asked first: the target and the documents it holds now. */
  confirmWrite?: { stage: string; target: string; count?: number | null; exists?: boolean }
  viewName: string
  viewOpen: boolean
  /** A view made from this pipeline, offered to open. */
  created?: string
  saved?: SavedPipeline[]
  saveName: string
  savedSelected?: string
}

/** Which documents Update many changes: the selected rows, every match of the query as last run
 *  (not only the page shown), or the whole collection. */
export type BulkScope = 'selection' | 'query' | 'all'
/** Update many: the scope and the update as typed, then a preview of exactly what would run. */
export type BulkUpdate = {
  scope: BulkScope
  text: string
  /** The time `new Date()` and `ISODate()` in the text stand for: fixed when the text changes,
   *  so that the update previewed and the update run are the same. */
  now: number
  /** Made for `basis` (the scope and update it resolved to); stale once they differ. */
  preview?: { basis: string; scope: UpdateScope; update: UpdateSpec; loading: boolean; result?: UpdatePreview; error?: string }
  /** The collection's name, typed to confirm an update of every document. */
  confirmName: string
  running: boolean
  /** The update running as a worker job. */
  job?: JobBox
  error?: string
}

export type CollTab = {
  id: string
  ns: Namespace
  kind: NodeKind
  title: string
  readOnly: boolean
  text: QueryText
  fieldErrors: Partial<Record<QueryField, string>>
  /** Field paths seen in this tab, on every page shown and in the sample taken when it opened,
   *  so the suggestions only grow and an empty result doesn't take them away. */
  seenFields: string[]
  pageSize: number
  /** The query as last run: paging and counting use it, not what is typed now. */
  spec?: QuerySpec
  queryId?: string
  page?: QueryPage
  loading: boolean
  error?: string
  count?: CountResult | 'counting'
  /** Bumped by each run, so a slow answer to an older run is dropped. */
  runToken: number
  resultView: ResultView
  relaxed: boolean
  selectedRows: string[]
  treeExpanded: string[]
  treeSelected?: string
  /** Sub-documents shown as dotted columns in the table. */
  flattened: string[]
  /** A table header clicked: the page's rows shown in that column's order, sorted here without
   *  a request. The query's own sort is untouched. It belongs to the run it was made in
   *  (`runToken`), so any new run, of whatever kind, shows its own order again. */
  headerSort?: HeaderSort
  /** Table columns (dotted names) chosen to filter by the selected rows' values. */
  filterColumns: string[]
  editor?: Editor
  confirmDelete?: { ids: JsonValue[] }
  bulk?: BulkUpdate
  builder: Group
  builderProblems: BuilderProblem[]
  builderOpen: boolean
  optionsOpen: boolean
  library?: QueryLibrary
  saveName: string
  librarySelected?: string
  notice?: TabNotice
  /** Long strings shown whole in the JSON results, instead of shortened. */
  fullValues?: boolean
  /** Results of a shell run, paged from the worker instead of a query. */
  shell?: { runId: string; index: number }
  /** An aggregation tab: results come from its pipeline. */
  agg?: AggState
  explain?: ExplainState
  /** A document tab's document. */
  focus?: DocFocus
  /** A document tab: it shows only `focus`, for this `_id`, and has no query. */
  docTab?: { id: JsonValue }
  /** A tab that only holds a new document's editor (Insert, Clone): it closes once the document
   *  is inserted or the editor cancelled, and shows `from` again, the tab it was opened from. */
  draft?: { from: string }
  /** A shell statement typed as the query or pipeline that needs a choice before it is used. */
  statement?: StatementOffer
  /** How the query is written: one shell statement, or the filter, projection and sort fields. */
  queryMode: QueryMode
  /** Shell mode's statement. Fields changed from elsewhere (history, the Query Builder, Filter by)
   *  write it again; see `withShell`. */
  shellText: string
  /** The fields as last read from `shellText`: while `text` is this object, the statement stays
   *  as typed (a count stays a count) instead of being written again from the fields. */
  shellRead?: QueryText
  /** Why the statement can't be run, shown under it. */
  shellError?: string
}

export type QueryMode = 'shell' | 'fields'

/** What to do with a statement read from the query bar or the pipeline's text:
 *  - `elsewhere`: it names another collection or database; open that one, or use this tab's.
 *  - `shell`: only the Mongo Shell runs it (it writes, or can't be read without running it). */
export type StatementOffer =
  | { kind: 'elsewhere'; read: StatementRead; target: Namespace }
  | { kind: 'shell'; text: string; reason: string; writes: boolean; updateMany?: { filter: JsonObject; update: JsonObject | JsonObject[] } }

export const collTabs = atom<Record<string, CollTab>>({})
export const tabOrder = atom<string[]>([])
export const defaultPageSize = atom<number>('mongo-studio.pageSize', DEFAULT_PAGE_SIZE, { persist: 'plugin' })
/** The results view and document view chosen last. Newly opened tabs and documents start in
 *  them; tabs brought back from the saved layout keep their own. They live in the plugin's
 *  storage rather than the `plugin` scope so that panels open in other windows follow along. */
export const lastResultView = atom<ResultView>('mongo-studio.resultView', 'table', { persist: 'storage' })
/** The query mode last chosen in a collection tab, which new tabs start in. */
export const lastQueryMode = atom<QueryMode>('mongo-studio.queryMode', 'shell', { persist: 'storage' })
export const lastDocView = atom<DocView>('mongo-studio.docView', 'tree', { persist: 'storage' })

/** Every view and its toolbar label. A `Record` so that a new view can't be left out. */
export const RESULT_VIEWS: Record<ResultView, string> = { table: 'Table', tree: 'Tree', json: 'JSON' }
export const DOC_VIEWS: Record<DocView, string> = { tree: 'Tree', json: 'JSON', shell: 'Shell' }

/** The views new tabs and documents start in: the ones chosen in Settings, or the remembered
 *  ones, falling back to the defaults if storage holds something unknown (`storage` values are
 *  kept as written, with no `migrate` step). */
export function startResultView(): ResultView {
  return startValue(settings().resultView, read(lastResultView), RESULT_VIEW_KEYS, 'table')
}

export function startDocView(): DocView {
  return startValue(settings().docView, read(lastDocView), DOC_VIEW_KEYS, 'tree')
}

/** Documents per page in a new tab: the size chosen in Settings, or the one used last. */
export function startPageSize(): PageSize {
  return startValue(settings().pageSize, read(defaultPageSize), PAGE_SIZES, DEFAULT_PAGE_SIZE)
}

const emptyText: QueryText = { filter: '', projection: '', sort: '', collation: '', skip: '', limit: '' }

export function tab(id: string): CollTab | undefined {
  return read(collTabs)[id]
}

export function change(id: string, fn: (t: CollTab) => CollTab | Partial<CollTab>): void {
  update(collTabs, (prev) => {
    const t = prev[id]
    if (!t) return prev
    const next = fn(t)
    const out = 'id' in next && next.id === t.id ? (next as CollTab) : { ...t, ...next }
    // A pipeline's results are its last stage's output, not the collection's documents: an
    // aggregation tab's fields stay the collection's (aggregationFields).
    return { ...prev, [id]: withShell(t, out.page && out.page !== t.page && !out.agg ? withSeenFields(out, out.page.docs) : out) }
  })
}

/** The tab with the field paths of `docs` added to the ones it has seen. */
function withSeenFields(t: CollTab, docs: readonly JsonValue[]): CollTab {
  const seen = new Set(t.seenFields)
  for (const d of docs) fieldPaths(d, '', seen)
  return seen.size === t.seenFields.length ? t : { ...t, seenFields: [...seen] }
}

/** Once, as a collection or its aggregation opens: a few random documents' fields, so the query
 *  bar and the aggregation's fields suggest the ones a page lacks. Views would run their whole pipeline for it, and time-series
 *  collections unpack their buckets, so neither is sampled. A failure only means fewer
 *  suggestions, so it is not reported. */
export async function sampleTabFields(id: string): Promise<void> {
  const t = tab(id)
  if (!t || t.kind !== 'coll' || !settings().sampleFields) return
  try {
    const { fields } = await plugin.request('query.fields', { ns: t.ns }, { timeoutMs: 60000 })
    change(id, (x) => {
      const seen = new Set([...x.seenFields, ...fields])
      return seen.size === x.seenFields.length ? x : { seenFields: [...seen] }
    })
  } catch {
    // Fewer suggestions; the page's own fields are still there.
  }
}

/** The fields changed from anywhere but the statement itself (typing in them, history, the Query
 *  Builder, Filter by, a header sort, Reset): Shell mode's statement is written again from them,
 *  unless the change wrote the statement too. */
function withShell(before: CollTab, after: CollTab): CollTab {
  if (after.text === before.text || after.text === after.shellRead || after.shellText !== before.shellText) return after
  return { ...after, shellText: queryStatement(after.ns.collection, after.text), shellError: undefined }
}

function patch(id: string, values: Partial<CollTab>): void {
  change(id, () => values)
}

export function nsLabel(ns: Namespace): string {
  return `${ns.db}.${ns.collection}`
}

/** A tab id from the namespace (FNV-1a), so reopening a collection finds its tab. Plain letters
 *  and digits: Orca keys and tab values stay simple. */
export function tabIdFor(ns: Namespace): string {
  return `coll-${hash([ns.connectionId, ns.db, ns.collection])}`
}

function hash(parts: string[]): string {
  let h = 0x811c9dc5
  for (const ch of JSON.stringify(parts)) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/** A document tab's id: one tab per document, found again when the same document is opened. */
export function docTabIdFor(ns: Namespace, docId: JsonValue): string {
  return `doc-${hash([ns.connectionId, ns.db, ns.collection, idKey(docId)])}`
}

/** Opens (or shows) the tab for a collection, view or time-series node of the tree. */
export async function openCollection(nodeKey: string): Promise<void> {
  const target = nodeTarget(nodeKey)
  if (!target.connectionId || !target.db || !target.collection) return
  const ns: Namespace = { connectionId: target.connectionId, db: target.db, collection: target.collection }
  const meta = read(nodeIndex)[nodeKey]
  await openNamespace(ns, meta?.kind ?? target.kind)
}

/** Opens (or shows) a collection's tab; with `text`, puts that query in its bar and runs it. */
/** The query tab open on `ns`, if any (not its aggregations or documents). */
export function queryTabFor(ns: Namespace): string | undefined {
  return read(tabOrder).find((id) => {
    const t = tab(id)
    return t && !t.docTab && !t.draft && !t.agg && t.ns.connectionId === ns.connectionId && t.ns.db === ns.db && t.ns.collection === ns.collection
  })
}

export async function openNamespace(ns: Namespace, kind: NodeKind, text?: QueryText): Promise<void> {
  const existing = queryTabFor(ns)
  if (existing) {
    set(view, existing)
    if (text) {
      patch(existing, { text, fieldErrors: {} })
      await runQuery(existing)
    }
    return
  }
  const id = tabIdFor(ns)
  const t: CollTab = { ...newTab(id, ns, kind, ns.collection), resultView: startResultView() }
  if (text) {
    t.text = text
    t.shellText = queryStatement(ns.collection, text)
  }
  update(collTabs, (prev) => ({ ...prev, [id]: t }))
  update(tabOrder, (prev) => [...prev, id])
  set(view, id)
  // In the background: opening waits for neither the sample nor its 60 s limit.
  void sampleTabFields(id)
  await Promise.all([runQuery(id, text !== undefined), loadLibrary(id)])
}

export function newTab(id: string, ns: Namespace, kind: NodeKind, title: string): CollTab {
  return {
    id,
    ns,
    kind,
    title,
    readOnly: kind === 'view',
    text: { ...emptyText },
    fieldErrors: {},
    seenFields: [],
    pageSize: startPageSize(),
    loading: false,
    runToken: 0,
    resultView: 'table',
    relaxed: startRelaxed(),
    selectedRows: [],
    treeExpanded: [],
    flattened: [],
    filterColumns: [],
    builder: emptyGroup(),
    builderProblems: [],
    builderOpen: false,
    optionsOpen: false,
    saveName: '',
    queryMode: startQueryMode(),
    shellText: queryStatement(ns.collection, emptyText)
  }
}

/** The mode chosen in this panel run. Switching twice within moments can let the storage write of
 *  the first choice land after the second and bring the atom back to it, so the run's own choice
 *  comes first; the atom carries it to the next run. */
let chosenQueryMode: QueryMode | undefined

export function chooseQueryMode(mode: QueryMode): void {
  chosenQueryMode = mode
  set(lastQueryMode, mode)
}

/** A new panel run starts from the stored choice. */
export function resetQueryModeRun(): void {
  chosenQueryMode = undefined
}

export function startQueryMode(): QueryMode {
  const m = chosenQueryMode ?? read(lastQueryMode)
  return m === 'fields' ? 'fields' : 'shell'
}

/** Whether a tab can be queried in Shell mode: a collection's own query, not shell results, an
 *  aggregation, one document or a new one. */
export function hasShellMode(t: CollTab): boolean {
  return !t.shell && !t.agg && !t.docTab && !t.draft
}

export function closeTab(id: string): void {
  const t = tab(id)
  if (t?.queryId && !t.shell) void plugin.request('query.close', { queryId: t.queryId }).catch(() => undefined)
  const order = read(tabOrder)
  const at = order.indexOf(id)
  const rest = order.filter((x) => x !== id)
  set(tabOrder, rest)
  update(collTabs, (prev) => {
    const next = { ...prev }
    delete next[id]
    return next
  })
  // A new document's tab gives the screen back to the tab it was opened from.
  const back = t?.draft && rest.includes(t.draft.from) ? t.draft.from : undefined
  if (read(view) === id) set(view, back ?? rest[Math.min(at, rest.length - 1)] ?? 'tree')
}

/** Closes the tabs of a deleted connection. */
export function closeTabsFor(connectionId: string): void {
  for (const id of read(tabOrder)) if (tab(id)?.ns.connectionId === connectionId) closeTab(id)
}

// ---- One document on its own ----

/** Whether a tab's documents can be opened on their own: they must come from the collection
 *  itself, so that reading one by `_id` finds the same document. */
export function canOpenDocuments(t: CollTab): boolean {
  return !t.shell && !t.agg
}

export function newFocus(docId: JsonValue, view: DocView = 'tree'): DocFocus {
  return { id: docId, loading: true, view, relaxed: startRelaxed(), expanded: [treeKey(0, [])] }
}

/** Reads the open document again, whole, from the server. */
export async function loadFocus(id: string): Promise<void> {
  const t = tab(id)
  const f = t?.focus
  if (!t || !f) return
  change(id, (x) => (x.focus ? { focus: { ...x.focus, loading: true, error: undefined } } : {}))
  let next: Partial<DocFocus>
  try {
    const { doc } = await plugin.request('doc.get', { ns: t.ns, id: f.id }, { timeoutMs: 60000 })
    // Found again (a document with the same _id came back): no longer deleted.
    next = doc ? { doc, loading: false, deleted: false } : { doc: undefined, loading: false, error: 'This document is no longer there: it was deleted, or its _id changed.' }
  } catch (error) {
    next = { loading: false, error: errorText(error) }
  }
  change(id, (x) => (x.focus && idKey(x.focus.id) === idKey(f.id) ? { focus: { ...x.focus, ...next } } : {}))
}

/** Adds a tab right after `fromId` (or last) and shows it. */
function addTabAfter(fromId: string, t: CollTab): void {
  update(collTabs, (prev) => ({ ...prev, [t.id]: t }))
  update(tabOrder, (prev) => {
    const at = prev.indexOf(fromId)
    return at < 0 ? [...prev, t.id] : [...prev.slice(0, at + 1), t.id, ...prev.slice(at + 1)]
  })
  set(view, t.id)
}

/** Opens a document in a tab of its own, next to the tab it came from, or shows its tab, read
 *  again. With `edit`, the tab opens on the document's editor; an editor already open there
 *  (the document's, or a field's) stays, with what was typed in it. The tab it came from stays
 *  as it was. */
export async function openDocument(fromId: string, docId: JsonValue, edit = false): Promise<void> {
  const from = tab(fromId)
  if (!from) return
  const id = docTabIdFor(from.ns, docId)
  const open = tab(id)
  if (open) {
    set(view, id)
    if (edit && open.editor) return
  } else {
    const title = `${from.ns.collection} · ${toShellInline(docId).slice(0, 24)}`
    addTabAfter(fromId, { ...newTab(id, from.ns, from.kind, title), readOnly: from.readOnly, docTab: { id: docId }, focus: newFocus(docId, startDocView()) })
  }
  await loadFocus(id)
  if (edit) {
    change(id, (t) =>
      t.focus?.doc && !t.focus.deleted && !t.readOnly && !t.editor
        ? { editor: { kind: 'doc', mode: 'edit', id: t.focus.id, syntax: 'shell', text: docText(t.focus.doc, 'shell') }, confirmDelete: undefined }
        : {}
    )
  }
}

/** A tab id for a new document's editor: a new one each time, so two drafts can be open. */
let drafts = 0
function draftTabId(ns: Namespace): string {
  drafts += 1
  return `new-${hash([ns.connectionId, ns.db, ns.collection, String(Date.now()), String(drafts)])}`
}

/** Opens a new document's editor (Insert, Clone) in a tab of its own, next to `fromId`. */
function openDraft(fromId: string, title: string, editor: DocEditor): void {
  const from = tab(fromId)
  if (!from) return
  const id = draftTabId(from.ns)
  addTabAfter(fromId, { ...newTab(id, from.ns, from.kind, `${from.ns.collection} · ${title}`), readOnly: from.readOnly, draft: { from: fromId }, editor })
}

export function setFocus(id: string, values: Partial<DocFocus>): void {
  change(id, (t) => (t.focus ? { focus: { ...t.focus, ...values } } : {}))
}

/** Asks before deleting the open document. */
export function askDeleteFocused(id: string): Promise<void> {
  const f = tab(id)?.focus
  return f ? askDeleteIds(id, [f.id]) : Promise.resolve()
}

export function setText(id: string, field: QueryField, value: string): void {
  change(id, (t) => ({
    text: { ...t.text, [field]: value },
    fieldErrors: withLiveProblem(t.fieldErrors, field, value),
    // A choice offered for the statement typed before no longer applies.
    ...(field === 'filter' && t.statement ? { statement: undefined } : {})
  }))
}

/** The error to show while a field is typed: what running it would say, unless the text only
 *  stopped early (a bracket, string or comment not closed yet, a name or number still being
 *  typed at the end), which waits for Run. */
export function liveProblem(field: QueryField, value: string, now = Date.now()): string | undefined {
  if (field === 'skip' || field === 'limit') return countProblem(field, value)
  // A whole statement pasted as the filter is read on Run, not parsed as a document.
  if (field === 'filter' && isShellStatement(value)) return undefined
  const problem = shellProblem(value, FIELD_NAMES[field], { now })
  return problem && !problem.unfinished ? problem.message : undefined
}

function withLiveProblem(errors: CollTab['fieldErrors'], field: QueryField, value: string): CollTab['fieldErrors'] {
  const out = { ...errors }
  // With checking while typing turned off, an error waits for Run, and typing clears it.
  const problem = settings().liveCheck ? liveProblem(field, value) : undefined
  if (problem) out[field] = problem
  else delete out[field]
  return out
}

/** Pretty-prints a field onto several lines. */
export function formatField(id: string, field: QueryField): void {
  change(id, (t) => {
    const result = formatQuery(t.text[field])
    if (!result.ok) return { fieldErrors: { ...t.fieldErrors, [field]: `Can't format: ${result.problem}` } }
    if (result.text.length > QUERY_TEXT_MAX) {
      const size = (n: number): string => n.toLocaleString('en-US')
      return { fieldErrors: { ...t.fieldErrors, [field]: `Formatted, this would be ${size(result.text.length)} characters, and the query history keeps up to ${size(QUERY_TEXT_MAX)}. Left as it is.` } }
    }
    return { text: { ...t.text, [field]: result.text }, fieldErrors: withLiveProblem(t.fieldErrors, field, result.text) }
  })
}

function countProblem(field: 'skip' | 'limit', value: string): string | undefined {
  const v = value.trim()
  return v === '' || /^\d+$/.test(v) ? undefined : `${field === 'skip' ? 'Skip' : 'Limit'} is a whole number, 0 or more.`
}

const FIELD_NAMES: Record<QueryField, string> = { filter: 'filter', projection: 'projection', sort: 'sort', collation: 'collation', skip: 'skip', limit: 'limit' }

/** The query bar as a spec, or an error per field that doesn't parse. */
export function specFromText(text: QueryText, now = Date.now()): { spec?: QuerySpec; errors: Partial<Record<QueryField, string>> } {
  const errors: Partial<Record<QueryField, string>> = {}
  const doc = (field: 'filter' | 'projection' | 'sort' | 'collation'): JsonObject | undefined => {
    try {
      return parseShellDocument(text[field], FIELD_NAMES[field], { now })
    } catch (error) {
      errors[field] = error instanceof ShellParseError ? error.message : errorText(error)
      return undefined
    }
  }
  const num = (field: 'skip' | 'limit'): number => {
    const problem = countProblem(field, text[field])
    if (problem) errors[field] = problem
    return problem ? 0 : Number(text[field].trim() || 0)
  }
  const filter = doc('filter')
  const projection = doc('projection')
  const sort = doc('sort')
  const collation = doc('collation')
  const skip = num('skip')
  const limit = num('limit')
  if (Object.keys(errors).length || !filter) return { errors }
  const spec: QuerySpec = { filter, skip, limit }
  if (projection && Object.keys(projection).length) spec.projection = projection
  if (sort && Object.keys(sort).length) spec.sort = sort
  if (collation && Object.keys(collation).length) spec.collation = collation
  return { spec, errors }
}

/** Runs what the query bar holds. `record` adds it to the history (not for the first open). */
export async function runQuery(id: string, record = true): Promise<void> {
  const t = tab(id)
  if (!t || t.agg) return
  if (t.shell) return goToPage(id, 0)
  const { spec, errors } = specFromText(t.text)
  if (!spec) {
    // Shell mode hides the fields: what stops them (a header sort, Reset, history on a field left
    // broken in Fields mode) shows under the statement instead.
    const field = (Object.keys(errors) as QueryField[])[0]
    const shellError = hasShellMode(t) && t.queryMode === 'shell' && field ? `The ${field} doesn't run: ${errors[field]} Switch to Filter, projection, sort to fix it.` : undefined
    patch(id, { fieldErrors: errors, ...(shellError ? { shellError } : {}) })
    return
  }
  if (t.queryId) void plugin.request('query.close', { queryId: t.queryId }).catch(() => undefined)
  const token = t.runToken + 1
  patch(id, { ...dropBulkPreview(t), loading: true, error: undefined, fieldErrors: {}, runToken: token, spec, count: 'counting', selectedRows: [], editor: undefined, confirmDelete: undefined, treeSelected: undefined, treeExpanded: [], notice: undefined, statement: undefined, shellError: undefined })
  const input = { ns: t.ns, spec, pageSize: t.pageSize, ...(record ? { text: t.text } : {}) }
  const counting = countQuery(id, token, spec)
  try {
    const page = await plugin.request('query.run', input, { timeoutMs: 120000 })
    if (tab(id)?.runToken !== token) {
      void plugin.request('query.close', { queryId: page.queryId }).catch(() => undefined)
      return
    }
    patch(id, { page, queryId: page.queryId, loading: false })
  } catch (error) {
    if (tab(id)?.runToken === token) patch(id, { loading: false, error: errorText(error), page: undefined, queryId: undefined })
  }
  await counting
  if (record) await loadLibrary(id)
}

async function countQuery(id: string, token: number, spec: QuerySpec | undefined): Promise<void> {
  const t = tab(id)
  if (!t) return
  const ran = t.agg?.ran
  try {
    const count = ran
      ? await plugin.request('agg.count', { ns: t.ns, pipeline: ran.pipeline, options: ran.options }, { timeoutMs: 60000 })
      : await plugin.request('query.count', { ns: t.ns, spec: spec! }, { timeoutMs: 60000 })
    if (tab(id)?.runToken === token) patch(id, { count })
  } catch (error) {
    if (tab(id)?.runToken === token) patch(id, { count: { count: null, approximate: false, ms: 0, error: errorText(error) } })
  }
}

export async function recount(id: string): Promise<void> {
  const t = tab(id)
  if (!t || t.shell || !(t.agg ? t.agg.ran && !hasWriteStage(t.agg.ran.pipeline) : t.spec)) return
  patch(id, { count: 'counting' })
  await countQuery(id, t.runToken, t.spec)
}

export async function goToPage(id: string, offset: number): Promise<void> {
  const t = tab(id)
  if (!t) return
  const ran = t.agg?.ran
  if (!(t.shell || (ran ? t.queryId : t.spec && t.queryId))) return
  if (ran && hasWriteStage(ran.pipeline)) {
    say(id, 'neutral', 'This pipeline writes to a collection, so it is not run again for a page. Run it to repeat the write.', 'results')
    return
  }
  const token = t.runToken
  patch(id, { ...dropBulkPreview(t), loading: true, error: undefined, selectedRows: [], editor: undefined, confirmDelete: undefined, treeSelected: undefined, treeExpanded: [] })
  try {
    const page = t.shell
      ? await plugin.request('shell.page', { runId: t.shell.runId, index: t.shell.index, offset: Math.max(0, offset), pageSize: t.pageSize }, { timeoutMs: 120000 })
      : ran
      ? await plugin.request('agg.page', { queryId: t.queryId!, ns: t.ns, pipeline: ran.pipeline, options: ran.options, offset: Math.max(0, offset), pageSize: t.pageSize }, { timeoutMs: 120000 })
      : await plugin.request('query.page', { queryId: t.queryId!, ns: t.ns, spec: t.spec!, offset: Math.max(0, offset), pageSize: t.pageSize }, { timeoutMs: 120000 })
    if (tab(id)?.runToken === token) patch(id, { page, loading: false })
  } catch (error) {
    if (tab(id)?.runToken === token) patch(id, { loading: false, error: errorText(error) })
  }
}

export function nextPage(id: string): Promise<void> {
  const p = tab(id)?.page
  return p ? goToPage(id, p.offset + p.docs.length) : Promise.resolve()
}

export function previousPage(id: string): Promise<void> {
  const t = tab(id)
  return t?.page ? goToPage(id, t.page.offset - t.pageSize) : Promise.resolve()
}

/** Shows a tab's results as `v`, with `extra` changes (such as the row to select). The choice
 *  is remembered for the next tab only from a collection's own tab: Shell and pipeline results
 *  are read-only, and a view picked to read them would leave new collection tabs without the
 *  Table's row actions. */
export function setResultView(id: string, v: ResultView, extra: Partial<CollTab> = {}): void {
  const t = tab(id)
  if (t && canOpenDocuments(t) && read(lastResultView) !== v) set(lastResultView, v)
  patch(id, { ...extra, resultView: v })
}

/** Shows the open document as `v`, and remembers it for the next document opened. */
export function setDocView(id: string, v: DocView): void {
  if (read(lastDocView) !== v) set(lastDocView, v)
  setFocus(id, { view: v })
}

export async function setPageSize(id: string, size: number): Promise<void> {
  set(defaultPageSize, size)
  patch(id, { pageSize: size })
  const t = tab(id)
  if (t?.page) await goToPage(id, t.page.offset)
}

/** Reloads what is on screen after an edit: the page, or a document tab's document. */
export async function reloadPage(id: string): Promise<void> {
  const t = tab(id)
  if (!t || t.draft) return
  if (t.docTab) return loadFocus(id)
  if (!t.page) return runQuery(id, false)
  const keepNotice = t.notice
  await goToPage(id, t.page.offset)
  patch(id, { notice: keepNotice })
  void recount(id)
}

/** After a write from tab `id`: its page or document, and the other tabs that show the same
 *  collection's documents. */
async function afterWrite(id: string): Promise<void> {
  const t = tab(id)
  if (!t) return
  await Promise.all([reloadPage(id), refreshNamespace(t.ns, [id])])
}

/** Reads again the pages and documents other tabs show of `ns`, after a write elsewhere: a query
 *  tab keeps its page, selected rows and expanded documents, so it stays as it was, with the new
 *  values. Shell and pipeline results are what a run returned, so they stay. */
export async function refreshNamespace(ns: Namespace, except: readonly string[]): Promise<void> {
  const same = (x: Namespace): boolean => x.connectionId === ns.connectionId && x.db === ns.db && x.collection === ns.collection
  const work: Promise<void>[] = []
  for (const id of read(tabOrder)) {
    const t = tab(id)
    if (!t || except.includes(id) || !same(t.ns) || t.shell || t.agg || t.draft) continue
    if (t.docTab) {
      if (t.focus && !t.focus.deleted && !t.focus.loading) work.push(loadFocus(id))
    } else if (t.page) {
      // Paging or a run already reading leaves it to them; a re-read already reading reads again.
      work.push(rereadPage(id))
    }
  }
  await Promise.all(work)
}

/** Tabs whose page is being read again, and whether another write asked for it meanwhile. */
const rereading = new Map<string, boolean>()

/** The page read again in place after a write elsewhere: what is selected, expanded and open on
 *  it stays (selection and tree keys follow each document by its _id), and so do an open editor
 *  and a deletion waiting for its confirmation. A bulk update's preview is dropped, since the
 *  documents it showed changed. It reads as paging does, with the tab loading, so that nothing
 *  else reads the same cursor at the same time; a write while it reads has it read once more. A
 *  failure leaves the page as it was. */
async function rereadPage(id: string): Promise<void> {
  if (rereading.has(id)) {
    rereading.set(id, true)
    return
  }
  const t = tab(id)
  if (!t?.page || !t.spec || !t.queryId || t.loading) return
  rereading.set(id, false)
  const { runToken, page: before } = t
  patch(id, { loading: true })
  const mine = (): CollTab | undefined => {
    const now = tab(id)
    return now && now.runToken === runToken && now.page === before ? now : undefined
  }
  try {
    const page = await plugin.request('query.page', { queryId: t.queryId, ns: t.ns, spec: t.spec, offset: before.offset, pageSize: t.pageSize }, { timeoutMs: 120000 })
    const now = mine()
    if (now) {
      const keys = new Set(rowKeys(page.docs))
      patch(id, {
        ...dropBulkPreview(now),
        page,
        loading: false,
        selectedRows: now.selectedRows.filter((k) => keys.has(k)),
        ...followTreeKeys(now, before.docs, page.docs)
      })
      void recount(id)
    }
  } catch {
    // The page stays as it was; running the query again reads it.
    if (mine()) patch(id, { loading: false })
  } finally {
    const again = rereading.get(id)
    rereading.delete(id)
    if (again) await rereadPage(id)
  }
}

/** The Tree view's expanded and selected keys name rows by their place on the page (`r3/…`):
 *  after the page is read again, each follows its document by _id to its new place, or goes. */
function followTreeKeys(t: CollTab, before: readonly JsonObject[], after: readonly JsonObject[]): Pick<CollTab, 'treeExpanded' | 'treeSelected'> {
  const oldKeys = rowKeys(before)
  const at = new Map(rowKeys(after).map((k, i) => [k, i]))
  const move = (key: string): string | undefined => {
    const { row, path } = parseTreeKey(key)
    const k = oldKeys[row]
    const to = k === undefined || k.startsWith('#') ? undefined : at.get(k)
    return to === undefined ? undefined : treeKey(to, path)
  }
  const selected = t.treeSelected === undefined ? undefined : move(t.treeSelected)
  return { treeExpanded: t.treeExpanded.map(move).filter((k): k is string => k !== undefined), treeSelected: selected }
}

/** A table column, as a header sort names it: the top-level field, and the key inside it when a
 *  sub-document is shown as columns. Two columns can share a dotted name (a top-level `a.b`
 *  next to `a` shown as columns), so the name alone can't say which was clicked. */
export type SortColumn = { field: string; sub?: string; name: string }
export type HeaderSort = SortColumn & { direction: SortDirection; runToken: number }

/** Header click: show the page's rows in that column's order. Only the panel sorts them; the
 *  query bar and the server's results stay as they were. */
export function sortBy(id: string, column: SortColumn, direction: SortDirection): void {
  const t = tab(id)
  if (!t) return
  const { field, sub, name } = column
  patch(id, { headerSort: { field, ...(sub === undefined ? {} : { sub }), name, direction, runToken: t.runToken } })
}

/** Back to the order the query, pipeline or script gave. */
export function clearHeaderSort(id: string): void {
  patch(id, { headerSort: undefined })
}

/** The header sort in force: none once a new run has replaced the results it was made for. */
export function activeHeaderSort(t: CollTab): HeaderSort | undefined {
  return t.headerSort && t.headerSort.runToken === t.runToken ? t.headerSort : undefined
}

/** A column's value in a document: the field, or a key of it when it is a sub-document. */
export function columnValue(doc: JsonObject, column: { field: string; sub?: string }): JsonValue | undefined {
  const v = doc[column.field]
  if (column.sub === undefined) return v
  return v !== undefined && isObject(v) && bsonType(v) === 'object' ? v[column.sub] : undefined
}

/** The collation the results were sorted with on the server, which a header sort follows too. */
function resultCollation(t: CollTab): JsonObject | undefined {
  if (t.shell) return undefined
  return t.agg ? t.agg.ran?.options.collation : t.spec?.collation
}

// One order per page and header sort: renders (a keystroke in the query bar, a selection) reuse
// it instead of sorting again. A new page is a new array, so it drops out of the cache.
const orders = new WeakMap<readonly JsonObject[], { key: string; order: number[] }>()

/** The page's documents as indexes in the order shown: the header sort's, or the page's own.
 *  Table, Tree, JSON, the selection and copies all follow it. */
export function pageOrder(t: CollTab): number[] {
  const docs = t.page?.docs ?? []
  const sort = activeHeaderSort(t)
  if (!sort) return docs.map((_, i) => i)
  const collation = resultCollation(t)
  const key = JSON.stringify([sort.field, sort.sub ?? null, sort.direction, collation ?? null])
  const cached = orders.get(docs)
  if (cached?.key === key) return cached.order
  const order = sortedOrder(docs.map((d) => columnValue(d, sort)), sort.direction, collation)
  orders.set(docs, { key, order })
  return order
}

export function resetQuery(id: string): Promise<void> {
  patch(id, { text: { ...emptyText }, fieldErrors: {} })
  return runQuery(id)
}

// ---- Rows, selection and documents ----

/** The longest `_id` used as a row key (Orca's own Table refused keys past 1,024 characters; the
 *  panel keeps keys that short). Two rows never share a key: the Table tells them apart by it. */
const ROW_KEY_MAX = 1000

/** Table row keys for a page: each document's `_id`, or its place on the page (`#3`) when it has
 *  none, when the `_id` is too long for a key, or when it repeats (as `$unwind` makes it). An `_id`
 *  key is JSON, so a string `_id` is quoted and never looks like a place. */
export function rowKeys(docs: readonly JsonObject[]): string[] {
  const seen = new Set<string>()
  return docs.map((d, i) => {
    const id = '_id' in d ? idKey(d._id!) : ''
    const key = id && id.length <= ROW_KEY_MAX && !seen.has(id) ? id : `#${i}`
    seen.add(key)
    return key
  })
}

export function selectedDocs(t: CollTab): JsonObject[] {
  const selected = new Set(t.selectedRows)
  const docs = t.page?.docs ?? []
  const keys = rowKeys(docs)
  // In the order shown, so copies come out as the rows read on screen.
  return pageOrder(t).filter((i) => selected.has(keys[i]!)).map((i) => docs[i]!)
}

// The Query Builder lists them in a Select, which takes 500 options.
const MAX_FIELDS = 400

/** Fields seen in this tab (every page shown, and the sample taken when it opened), for the
 *  builder, the field picker and the query bar's suggestions. */
export function sampledFields(t: CollTab): string[] {
  return fieldList(t.seenFields)
}

/** Field paths in the order the panel lists them: `_id` first, then by name, at most MAX_FIELDS. */
export function fieldList(fields: Iterable<string>): string[] {
  const sorted = [...fields].sort((a, b) => (a === '_id' ? -1 : b === '_id' ? 1 : a.localeCompare(b)))
  return sorted.slice(0, MAX_FIELDS)
}

export function say(id: string, tone: TabNotice['tone'], text: string, at: NoticeAt = 'top'): void {
  patch(id, { notice: { tone, text, at } })
}

/** Whether a document the page shortened can be read again whole for a copy: only from a
 *  collection (in a view or a time-series collection `_id` need not be unique), by a query with no
 *  projection (a re-read would add fields the person projected away and drop computed ones), and
 *  with an `_id` that was not shortened itself. */
function canReread(t: CollTab, doc: JsonObject): boolean {
  if (t.shell || t.agg || t.kind !== 'coll') return false
  if (t.spec?.projection && Object.keys(t.spec.projection).length) return false
  return '_id' in doc && !hasTruncated(doc._id)
}

/** Copies documents to the system clipboard as Extended JSON, relaxed or canonical as the tab
 *  shows it (or as `relaxed` says, for an open document): one document as an object, several as
 *  an array. What is copied is what the page
 *  shows; a document whose values the page shortened is read again whole when it can be. The
 *  worker writes the text, so the page goes to it compact rather than indented. */
export async function copyAsJson(id: string, docs: readonly JsonObject[], relaxed?: boolean): Promise<void> {
  const t = tab(id)
  if (!t || docs.length === 0) return
  const page = t.page
  const cut = (d: JsonObject): boolean => (page ? page.truncated.includes(page.docs.indexOf(d)) : false)
  const items: CopyItem[] = docs.map((doc) => (cut(doc) && canReread(t, doc) ? { doc, reread: true } : { doc }))
  const r = await plugin.request('clipboard.copyDocuments', { ns: t.ns, items, relaxed: relaxed ?? t.relaxed }, { timeoutMs: 60000 })
  const shortened = items.filter((item) => !item.reread && cut(item.doc)).length + r.gone
  const n = r.copied
  const what = `${n.toLocaleString('en-US')} document${n === 1 ? '' : 's'}`
  const note = shortened
    ? ` ${shortened === n ? (n === 1 ? 'It has' : 'They have') : `${shortened.toLocaleString('en-US')} of them have`} long values shortened, as on this page.`
    : ''
  say(id, 'success', `Copied ${what} as JSON.${note}`, 'results')
}

async function fullDocument(t: CollTab, docId: JsonValue): Promise<JsonObject> {
  const { doc } = await plugin.request('doc.get', { ns: t.ns, id: docId }, { timeoutMs: 60000 })
  if (!doc) throw new Error('That document is no longer there: it was deleted, or its _id changed. Run the query again.')
  return doc
}

/** Opens the field editor on a field of a document, with the whole document fetched first. */
export async function editField(id: string, docId: JsonValue, path: Path): Promise<void> {
  const t = tab(id)
  if (!t) return
  try {
    const doc = await fullDocument(t, docId)
    const value = valueAt(doc, path)
    if (value === undefined) throw new Error('That field is not in the document any more. Run the query again.')
    patch(id, { editor: { kind: 'field', id: docId, path, original: value, draft: draftFromValue(value) }, confirmDelete: undefined })
  } catch (error) {
    say(id, 'danger', errorText(error), 'results')
  }
}

/** A new top-level field, typed in by name. */
export function addField(id: string, docId: JsonValue): void {
  patch(id, { editor: { kind: 'field', id: docId, path: [], original: undefined, draft: draftFromValue(''), adding: true, newName: '' }, confirmDelete: undefined })
}

export function setDraft(id: string, draft: FieldDraft): void {
  change(id, (t) => (t.editor?.kind === 'field' ? { editor: { ...t.editor, draft, error: undefined } } : {}))
}

export function setNewFieldName(id: string, name: string): void {
  change(id, (t) => (t.editor?.kind === 'field' ? { editor: { ...t.editor, newName: name, error: undefined } } : {}))
}

/** Closes the editor; a new document's tab closes with it. */
export function closeEditor(id: string): void {
  if (tab(id)?.draft) closeTab(id)
  else patch(id, { editor: undefined })
}

function editorError(id: string, error: string): void {
  change(id, (t) => (t.editor ? { editor: { ...t.editor, error, saving: false } } : {}))
}

/** Splits a typed field name into a path: `a.b` is nested, as $set reads it. */
function typedPath(name: string): Path | string {
  const n = name.trim()
  if (!n) return 'Name the field.'
  if (n.startsWith('$')) return 'A field name cannot start with $.'
  if (n.split('.').some((s) => s === '')) return 'A field name cannot have an empty part between dots.'
  if (n === '_id' || n.startsWith('_id.')) return "A document's _id can't change. Clone the document to give the copy a new _id."
  return n.split('.')
}

export async function saveField(id: string): Promise<void> {
  const t = tab(id)
  const e = t?.editor
  // A second Enter while it saves does nothing, as the disabled button does.
  if (!t || e?.kind !== 'field' || e.saving) return
  const result = valueFromDraft(e.draft)
  if (!result.ok) return editorError(id, result.error)
  let path = e.path
  if (e.adding) {
    const typed = typedPath(e.newName ?? '')
    if (typeof typed === 'string') return editorError(id, typed)
    path = typed
  }
  change(id, (x) => (x.editor ? { editor: { ...x.editor, saving: true, error: undefined } } : {}))
  try {
    const r = await plugin.request('doc.updateField', { ns: t.ns, id: e.id, path, value: result.value }, { timeoutMs: 60000 })
    patch(id, { editor: undefined })
    say(id, 'success', r.modified ? `Saved ${path.join('.')}.` : `${path.join('.')} already had that value.`, 'results')
    await afterWrite(id)
  } catch (error) {
    editorError(id, errorText(error))
  }
}

export async function removeField(id: string): Promise<void> {
  const t = tab(id)
  const e = t?.editor
  if (!t || e?.kind !== 'field' || e.adding || e.saving) return
  change(id, (x) => (x.editor ? { editor: { ...x.editor, saving: true, error: undefined } } : {}))
  try {
    await plugin.request('doc.updateField', { ns: t.ns, id: e.id, path: e.path, remove: true }, { timeoutMs: 60000 })
    patch(id, { editor: undefined })
    say(id, 'success', `Removed ${e.path.join('.')}.`, 'results')
    await afterWrite(id)
  } catch (error) {
    editorError(id, errorText(error))
  }
}

function docText(doc: JsonValue, syntax: 'shell' | 'ejson'): string {
  return syntax === 'shell' ? toShell(doc) : toJsonText(doc, false)
}

/** Edits a whole document in its document tab: opened on the editor from the results, or in
 *  place in the document's own tab. */
export async function editDocument(id: string, docId: JsonValue): Promise<void> {
  const t = tab(id)
  if (!t) return
  if (!t.docTab) return openDocument(id, docId, true)
  try {
    const doc = await fullDocument(t, docId)
    patch(id, { editor: { kind: 'doc', mode: 'edit', id: docId, syntax: 'shell', text: docText(doc, 'shell') }, confirmDelete: undefined })
  } catch (error) {
    say(id, 'danger', errorText(error), 'results')
  }
}

/** A copy of a document without its _id, in a new document's tab. */
export async function cloneDocument(id: string, docId: JsonValue): Promise<void> {
  const t = tab(id)
  if (!t) return
  try {
    const { _id: _drop, ...copy } = await fullDocument(t, docId)
    void _drop
    openDraft(id, `clone of ${toShellInline(docId).slice(0, 24)}`, { kind: 'doc', mode: 'clone', syntax: 'shell', text: docText(copy, 'shell') })
  } catch (error) {
    say(id, 'danger', errorText(error), 'results')
  }
}

export function insertDocument(id: string): void {
  openDraft(id, 'new document', { kind: 'doc', mode: 'insert', syntax: 'shell', text: '{\n  \n}' })
}

export function setDocText(id: string, text: string): void {
  change(id, (t) => (t.editor?.kind === 'doc' ? { editor: { ...t.editor, text, error: undefined, switchError: undefined } } : {}))
}

/** Shell ↔ Extended JSON: the text is converted when it parses, otherwise it says why not. */
export function setDocSyntax(id: string, syntax: 'shell' | 'ejson'): void {
  change(id, (t) => {
    const e = t.editor
    if (e?.kind !== 'doc' || e.syntax === syntax) return {}
    try {
      return { editor: { ...e, syntax, text: docText(parseShell(e.text), syntax), error: undefined, switchError: undefined } }
    } catch (error) {
      return { editor: { ...e, checked: e.text, switchError: `Fix the document before switching: ${errorText(error)}` } }
    }
  })
}

/** Where a document's text stops parsing, if it does, and whether to show it now: as it is
 *  typed (when the setting says to, and the text isn't only unfinished), or once Save found it. */
export function docProblem(e: DocEditor, now = Date.now()): { problem?: ShellParseError; shown: boolean } {
  const problem = shellProblem(e.text, 'document', { now })
  if (!problem) return { shown: false }
  return { problem, shown: e.checked === e.text || (settings().liveCheck && !problem.unfinished) }
}

/** Field names a document editor suggests: the collection's, as its query tab has seen and
 *  sampled them, and the document's own. */
export function editorFields(t: CollTab): string[] {
  const query = queryTabFor(t.ns)
  const seen = new Set([...t.seenFields, ...(query ? (tab(query)?.seenFields ?? []) : [])])
  if (t.focus?.doc) fieldPaths(t.focus.doc, '', seen)
  return [...seen]
}

/** The document text as a document, or why it can't be saved. */
export function parseDocText(text: string): { doc?: JsonObject; error?: string } {
  try {
    const doc = parseShell(text, { now: Date.now() })
    if (bsonType(doc) !== 'object') return { error: 'A document is written in { }.' }
    if (!fitsHost({ doc })) {
      return { error: 'This document is too big to send from here: Orca lets a panel send at most 1 MiB and 10,000 values at once. Use the shell for it.' }
    }
    return { doc: doc as JsonObject }
  } catch (error) {
    return { error: errorText(error) }
  }
}

export async function saveDocument(id: string): Promise<void> {
  const t = tab(id)
  const e = t?.editor
  // A second Ctrl+Enter while it saves does nothing, as the disabled button does: it would insert
  // the document twice.
  if (!t || e?.kind !== 'doc' || e.saving) return
  // A problem in the text is shown where it is, in the field, rather than as an error.
  if (shellProblem(e.text, 'document', { now: Date.now() })) {
    change(id, (x) => (x.editor?.kind === 'doc' ? { editor: { ...x.editor, checked: x.editor.text } } : {}))
    return
  }
  const { doc, error } = parseDocText(e.text)
  if (!doc) return editorError(id, error!)
  change(id, (x) => (x.editor ? { editor: { ...x.editor, saving: true, error: undefined } } : {}))
  try {
    if (e.mode === 'edit') {
      const r = await plugin.request('doc.replace', { ns: t.ns, id: e.id!, doc }, { timeoutMs: 60000 })
      say(id, 'success', r.modified ? 'Document saved.' : 'Nothing changed.', 'results')
      patch(id, { editor: undefined })
      await afterWrite(id)
      return
    }
    const r = await plugin.request('doc.insert', { ns: t.ns, docs: [doc] }, { timeoutMs: 60000 })
    // Inserting is a new document's tab's whole job (Insert and Clone open one): it closes, and
    // the tab it came from says so (or the collection's, if that one was closed), its page read
    // again in place. With neither open, the tab stays to say it.
    const done = `Inserted a document with _id ${toShellInline(r.insertedIds[0] ?? null)} into ${nsLabel(t.ns)}.`
    const to = (t.draft && tab(t.draft.from) ? t.draft.from : undefined) ?? queryTabFor(t.ns)
    if (t.draft && to) {
      closeTab(id)
      set(view, to)
      say(to, 'success', done, 'results')
    } else {
      patch(id, { editor: undefined })
      say(id, 'success', done)
    }
    await refreshNamespace(t.ns, [])
  } catch (error) {
    editorError(id, errorText(error))
  }
}

/** Asks before deleting the selected documents, or deletes them at once when Settings says not
 *  to ask. */
export function askDelete(id: string): Promise<void> {
  const t = tab(id)
  if (!t) return Promise.resolve()
  const docs = selectedDocs(t).filter((d) => '_id' in d)
  return docs.length ? askDeleteIds(id, docs.map((d) => d._id!)) : Promise.resolve()
}

/** Asks first, or deletes at once when Settings says not to ask: then no confirmation shows, so
 *  nothing on screen can cancel or repeat it while it runs. */
export function askDeleteIds(id: string, ids: JsonValue[]): Promise<void> {
  if (!settings().confirmDeleteDocs) {
    patch(id, { editor: undefined })
    return deleteDocuments(id, ids)
  }
  patch(id, { confirmDelete: { ids }, editor: undefined })
  return Promise.resolve()
}

export function confirmDeletion(id: string): Promise<void> {
  const ids = tab(id)?.confirmDelete?.ids
  return ids ? deleteDocuments(id, ids) : Promise.resolve()
}

/** Tabs with a deletion running: pressing Delete again meanwhile does nothing. */
const deleting = new Set<string>()

async function deleteDocuments(id: string, ids: JsonValue[]): Promise<void> {
  const t = tab(id)
  if (!t || deleting.has(id)) return
  deleting.add(id)
  try {
    const r = await plugin.request('doc.deleteMany', { ns: t.ns, ids }, { timeoutMs: 120000 })
    patch(id, { confirmDelete: undefined, selectedRows: [] })
    say(id, 'success', `Deleted ${r.deleted.toLocaleString('en-US')} document${r.deleted === 1 ? '' : 's'} from ${nsLabel(t.ns)}.`, 'results')
    // The documents' own tabs stay, saying they are gone.
    for (const docId of ids) {
      const docTab = docTabIdFor(t.ns, docId)
      if (tab(docTab)) setFocus(docTab, { deleted: true, doc: undefined, error: undefined, loading: false })
    }
    if (t.docTab) await refreshNamespace(t.ns, [id])
    else await afterWrite(id)
  } catch (error) {
    patch(id, { confirmDelete: undefined })
    say(id, 'danger', errorText(error), 'results')
  } finally {
    deleting.delete(id)
  }
}

// ---- Update many ----

/** Whether a tab can update documents in bulk: a collection's own query, not a view, shell
 *  results, an aggregation or one document. */
export function canUpdateMany(t: CollTab): boolean {
  return !t.readOnly && t.kind !== 'view' && !t.shell && !t.agg && !t.docTab && !t.draft
}

/** A page shows long values cut down; such an `_id` would match nothing. */
function usableId(id: JsonValue): boolean {
  return !hasTruncated(id)
}

/** The documents a scope stands for now, or why it can't be used. `skipped`: selected rows
 *  without an `_id`, or with one too long to show, which can't be named. */
export function bulkScope(t: CollTab, kind: BulkScope): { scope?: UpdateScope; error?: string; skipped?: number } {
  if (kind === 'all') return { scope: { kind: 'all' } }
  if (kind === 'query') {
    if (!t.spec) return { error: 'Run the query first: the update reaches what it matched.' }
    return { scope: { kind: 'filter', filter: t.spec.filter, ...(t.spec.collation ? { collation: t.spec.collation } : {}) } }
  }
  const docs = selectedDocs(t)
  const ids = docs.filter((d) => '_id' in d && usableId(d._id!)).map((d) => d._id!)
  if (docs.length === 0) return { error: 'Select rows in the results first.' }
  if (ids.length === 0) return { error: "The selected documents have no _id that can be named (a projection left it out, or it is too long to show)." }
  return { scope: { kind: 'ids', ids }, skipped: docs.length - ids.length }
}

export type BulkPlan = { scope?: UpdateScope; update?: UpdateSpec; basis?: string; scopeError?: string; updateError?: string; skipped?: number }

/** The scope and update the card holds now, and the key a preview of them is made for. Worked
 *  out once per render and passed along: it parses the update and walks the selection. */
export function bulkPlan(t: CollTab): BulkPlan {
  const b = t.bulk
  if (!b) return {}
  const s = bulkScope(t, b.scope)
  const u = parseUpdateText(b.text, b.now)
  const basis = s.scope && u.update ? JSON.stringify([s.scope, u.update]) : undefined
  return { scope: s.scope, update: u.update, basis, scopeError: s.error, updateError: u.error, skipped: s.skipped }
}

/** The preview, when it was made for what the card holds now. */
export function currentPreview(t: CollTab, plan: BulkPlan = bulkPlan(t)): BulkUpdate['preview'] {
  const p = t.bulk?.preview
  return p && p.basis === plan.basis ? p : undefined
}

/** What a tab change that makes a preview stale (a new run, another page, another selection) does
 *  to the card: the preview and its confirmation go, so going back never brings them back. */
export function dropBulkPreview(t: CollTab): Partial<CollTab> {
  return t.bulk && !t.bulk.running && t.bulk.preview ? { bulk: { ...t.bulk, preview: undefined, confirmName: '' } } : {}
}

export function openUpdateMany(id: string, scope?: BulkScope): void {
  const t = tab(id)
  if (!t || !canUpdateMany(t)) return
  // A running update keeps its card until it ends.
  if (t.bulk?.running) return
  const start: BulkScope = scope ?? (selectedDocs(t).some((d) => '_id' in d) ? 'selection' : 'query')
  patch(id, { bulk: { scope: start, text: t.bulk?.text ?? '', now: Date.now(), confirmName: '', running: false }, editor: undefined, confirmDelete: undefined })
}

export function closeUpdateMany(id: string): void {
  if (tab(id)?.bulk?.running) return
  patch(id, { bulk: undefined })
}

/** Changes the scope or the text; what was previewed or confirmed no longer applies. */
export function setBulk(id: string, values: Partial<Pick<BulkUpdate, 'scope' | 'text' | 'confirmName'>>): void {
  change(id, (t) => {
    if (!t.bulk || t.bulk.running) return {}
    const reset = 'scope' in values || 'text' in values ? { preview: undefined, confirmName: '', error: undefined } : {}
    const now = 'text' in values ? { now: Date.now() } : {}
    return { bulk: { ...t.bulk, ...reset, ...now, ...values } }
  })
}

/** Counts what the update reaches and tries it on one document, without saving anything. */
export async function previewUpdateMany(id: string): Promise<void> {
  const t = tab(id)
  if (!t?.bulk || t.bulk.running) return
  const plan = bulkPlan(t)
  if (!plan.scope || !plan.update || !plan.basis) return
  const { scope, update, basis } = plan
  change(id, (x) => (x.bulk ? { bulk: { ...x.bulk, error: undefined, confirmName: '', preview: { basis, scope, update, loading: true } } } : {}))
  let next: Partial<NonNullable<BulkUpdate['preview']>>
  try {
    next = { loading: false, result: await plugin.request('doc.updatePreview', { ns: t.ns, scope, update }, { timeoutMs: 120000 }) }
  } catch (error) {
    next = { loading: false, error: errorText(error) }
  }
  change(id, (x) => (x.bulk?.preview?.basis === basis ? { bulk: { ...x.bulk, preview: { ...x.bulk.preview, ...next } } } : {}))
}

/** Whether the update can run: a preview of what the card holds, where the server didn't refuse
 *  the change on the first document (updateMany would stop partway, after changing others), and
 *  for every document, the collection's name typed exactly, unless Settings turned that off. */
export function bulkConfirmed(t: CollTab, plan: BulkPlan = bulkPlan(t)): boolean {
  const p = currentPreview(t, plan)
  if (!t.bulk || t.bulk.running || !p?.result || p.result.sample?.error) return false
  return !scopeIsEverything(p.scope) || !settings().confirmByName || t.bulk.confirmName === t.ns.collection
}

/** Runs exactly what was previewed, as a worker job, and follows it to its end. */
export async function runUpdateMany(id: string): Promise<void> {
  const t = tab(id)
  const p = t && currentPreview(t)
  if (!t?.bulk || !p?.result || !bulkConfirmed(t)) return
  change(id, (x) => (x.bulk ? { bulk: { ...x.bulk, running: true, error: undefined, job: undefined } } : {}))
  // However it ends short of success, the preview goes: the collection may have changed, and
  // pressing again must not repeat an update that may have run.
  const fail = (error: string): void => change(id, (x) => (x.bulk ? { bulk: { ...x.bulk, running: false, job: undefined, preview: undefined, confirmName: '', error } } : {}))
  let jobId: string
  try {
    jobId = (await plugin.request('doc.updateMany', { ns: t.ns, scope: p.scope, update: p.update }, { timeoutMs: 60000 })).jobId
  } catch (error) {
    return fail(errorText(error))
  }
  change(id, (x) => (x.bulk ? { bulk: { ...x.bulk, job: { jobId } } } : {}))
  const end = await followJob(
    jobId,
    () => tab(id)?.bulk?.job,
    (job) => change(id, (x) => (x.bulk ? { bulk: { ...x.bulk, job } } : {}))
  )
  if (end?.status === 'done' && end.result?.kind === 'update') {
    patch(id, { bulk: undefined, selectedRows: [] })
    say(id, 'success', `Updated ${nsLabel(t.ns)}: ${end.result.matched.toLocaleString('en-US')} matched, ${end.result.modified.toLocaleString('en-US')} modified.`, 'results')
    await afterWrite(id)
    return
  }
  if (end) return fail(end.message ?? `The update ended: ${end.status}.`)
  const lost = tab(id)?.bulk?.job?.error
  fail(`Lost track of the update${lost ? ` (${lost})` : ''}. The server may still be applying it: preview again to see what is left.`)
}

// ---- Tree view keys ----

/** `r3` is the fourth document; `r3/items/#0/sku` a field in it. */
export function treeKey(row: number, path: Path): string {
  return [`r${row}`, ...path.map((s) => (typeof s === 'number' ? `#${s}` : encodeURIComponent(s)))].join('/')
}

export function parseTreeKey(key: string): { row: number; path: Path } {
  const [head, ...rest] = key.split('/')
  return { row: Number(head!.slice(1)), path: rest.map((s) => (s.startsWith('#') ? Number(s.slice(1)) : decodeURIComponent(s))) }
}

// ---- Query Builder ----

export function setBuilder(id: string, builder: Group): void {
  patch(id, { builder, builderProblems: [] })
}

/** "Add to query": a condition on this field and value, in the builder. */
export function addToQuery(id: string, path: Path, value: JsonValue | undefined): void {
  addValuesToQuery(id, builderField(path), value === undefined ? [] : [value])
}

/** A field path as the builder names it: array places left out, so `items.sku` matches the
 *  value in any element. */
export function builderField(path: Path): string {
  return path.filter((p) => typeof p === 'string').join('.')
}

/** A builder condition that `field` is one of `values`: equal to one, or one of several. A value
 *  a row can't hold (a sub-document, an array, one cut short) makes it "exists" instead. */
export function addValuesToQuery(id: string, field: string, values: readonly JsonValue[]): void {
  const seen = new Set<string>()
  const distinct: JsonValue[] = []
  for (const v of values) if (!seen.has(idKey(v))) seen.add(idKey(v)), distinct.push(v)
  const usable = distinct.length > 0 && distinct.every((v) => !hasTruncated(v) && bsonType(v) !== 'object' && bsonType(v) !== 'array')
  const cond = !usable
    ? newCondition(field, 'exists', '')
    : distinct.length === 1
      ? newCondition(field, 'eq', toShellInline(distinct[0]!))
      : newCondition(field, 'in', `[${distinct.map((v) => toShellInline(v)).join(', ')}]`)
  change(id, (t) => ({ builder: { ...t.builder, items: [...t.builder.items, cond] }, builderOpen: true, builderProblems: [] }))
  say(id, 'neutral', `Added ${field} to the Query Builder. Apply it to the filter to run it.`, 'builder')
}

/** Whether the table can filter by its selected rows: the tab's own query, which has a filter
 *  to put them in. Document tabs show no table; shell results and pipelines have no filter. */
export function canFilterBySelection(t: CollTab): boolean {
  return canOpenDocuments(t)
}

export function toggleFilterColumn(id: string, name: string): void {
  change(id, (t) => ({ filterColumns: t.filterColumns.includes(name) ? t.filterColumns.filter((c) => c !== name) : [...t.filterColumns, name] }))
}

/** Filter by the selected rows: `filter` (from `filterFromRows`) replaces the filter typed, or
 *  is ANDed onto it as typed, and the query runs from its first match. */
export async function filterBySelection(id: string, filter: JsonObject, mode: 'replace' | 'merge'): Promise<void> {
  const t = tab(id)
  if (!t) return
  let text = toShellInline(filter)
  if (mode === 'merge') {
    let base: JsonObject
    try {
      base = parseShellDocument(t.text.filter, 'filter', { now: Date.now() })
    } catch (error) {
      patch(id, { fieldErrors: { ...t.fieldErrors, filter: errorText(error) } })
      return
    }
    const merged = mergeFilterText(t.text.filter, base, filter)
    if (merged === undefined) return say(id, 'neutral', 'The filter already has these conditions.', 'results')
    text = merged
  }
  if (text.length > QUERY_TEXT_MAX) {
    return say(id, 'danger', `This filter would be ${text.length.toLocaleString('en-US')} characters, and the query history keeps up to ${QUERY_TEXT_MAX.toLocaleString('en-US')}. Select fewer rows.`, 'results')
  }
  setText(id, 'filter', text)
  // The new filter matches fewer documents: a skip typed for the old one could pass them all.
  setText(id, 'skip', '')
  await runQuery(id)
}

export async function applyBuilder(id: string): Promise<void> {
  const t = tab(id)
  if (!t) return
  const { filter, problems } = builderToFilter(t.builder)
  if (problems.length) {
    patch(id, { builderProblems: problems })
    return
  }
  setText(id, 'filter', Object.keys(filter).length ? toShellInline(filter) : '')
  patch(id, { builderProblems: [] })
  await runQuery(id)
}

export function loadBuilderFromFilter(id: string): void {
  const t = tab(id)
  if (!t) return
  try {
    const filter = parseShellDocument(t.text.filter, 'filter', { now: Date.now() })
    const g = filterToBuilder(filter)
    if (!g) {
      say(id, 'neutral', "This filter uses operators the Query Builder can't show. Keep editing it as text.", 'builder')
      return
    }
    patch(id, { builder: g, builderProblems: [], builderOpen: true })
  } catch (error) {
    patch(id, { fieldErrors: { ...t.fieldErrors, filter: errorText(error) } })
  }
}

// ---- History and saved queries ----

export async function loadLibrary(id: string): Promise<void> {
  const t = tab(id)
  if (!t) return
  try {
    patch(id, { library: await plugin.request('history.list', { ns: t.ns }) })
  } catch {
    // History is a convenience; the tab works without it.
  }
}

export function useQuery(id: string, query: QueryText): Promise<void> {
  patch(id, { text: { ...query }, fieldErrors: {}, optionsOpen: Boolean(query.collation || query.skip || query.limit) })
  return runQuery(id)
}

export async function saveQuery(id: string): Promise<void> {
  const t = tab(id)
  if (!t) return
  try {
    const library = await plugin.request('saved.save', { ns: t.ns, name: t.saveName, query: t.text })
    patch(id, { library, saveName: '' })
    say(id, 'success', `Saved the query as "${t.saveName.trim()}".`, 'library')
  } catch (error) {
    say(id, 'danger', errorText(error), 'library')
  }
}

export async function deleteSaved(id: string, name: string): Promise<void> {
  const t = tab(id)
  if (!t) return
  patch(id, { library: await plugin.request('saved.delete', { ns: t.ns, name }), librarySelected: undefined })
}

export async function clearHistory(id: string): Promise<void> {
  const t = tab(id)
  if (!t) return
  patch(id, { library: await plugin.request('history.clear', { ns: t.ns }), librarySelected: undefined })
}
