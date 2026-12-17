// Collection tabs over a stand-in worker: querying, paging, the views, the editors, the Query
// Builder and history. What the person sees, and what reaches the worker.
import { assert, describe, mockHost, mount, test, type MockRequests, type MountOptions } from './ui/testing'
import type { ConnectionsState, JobState, QueryLibrary, QueryPage, QuerySpec, QueryText } from './protocol'
import type { JsonObject, JsonValue } from './shared/ejson-view'
import * as panel from './panel'
import { change, closeTab, docTabIdFor, refreshNamespace, runQuery, saveDocument, tab, tabIdFor, treeKey } from './panel/collection-state'
import { itemNamed, type Menu, type TableMenuTarget } from './panel/menu'
import { documentTreeMenu, resultTreeMenu } from './panel/results-menu'
import { choose, item, labels, onField, onNode, onResultItem, onRow, tableMenuOf } from './test-menus'
import { AGGREGATION_PLACES, COLLECTION_PLACES, noticePlace } from './panel/notice-view'
import { currentCompletions, foldedRanges } from './ui/codemirror'

const state: ConnectionsState = {
  connections: [{ id: 'c1', name: 'Local dev', group: '', subtitle: 'localhost', topology: 'replicaSet', connected: true, readOnly: false }],
  favourites: [],
  secretsProtection: 'os-keyring'
}

const oid = (n: number): JsonObject => ({ $oid: `6542f1a2b3c4d5e6f7a8b9${String(n).padStart(2, '0')}` })
const orders: JsonObject[] = Array.from({ length: 3 }, (_, i) => ({
  _id: oid(i),
  status: i === 0 ? 'shipped' : 'pending',
  total: { $numberDecimal: `${(i + 1) * 10}.5` },
  qty: { $numberInt: String(i + 1) },
  payment: { method: 'card', last4: '1234' },
  createdAt: { $date: { $numberLong: '1794832496789' } }
}))

type Calls = { runs: { spec: QuerySpec; pageSize: number; text?: QueryText }[]; pages: { offset: number }[]; [k: string]: unknown[] }

function setup(extra: MockRequests = {}, kind: 'coll' | 'view' = 'coll', storage: Record<string, JsonValue> = {}, settings: Record<string, JsonValue> = {}) {
  const calls: Calls = { runs: [], pages: [], updates: [], replaces: [], inserts: [], deletes: [] }
  let library: QueryLibrary = { history: [], saved: [] }
  const page = (offset: number, docs: JsonObject[], hasMore: boolean): QueryPage => ({ queryId: 'q1', offset, docs, truncated: [], hasMore, stoppedForSize: false, ms: 3 })
  const host = mockHost({
    // These tests are about the fields; Shell mode, the default, has its own in panel-data.
    storage: { 'mongo-studio.queryMode': 'fields', ...storage },
    settings,
    requests: {
      'connections.state': state,
      'tree.children': ({ key }) =>
        key === 'conn:c1'
          ? { nodes: [{ key: 'conn:c1/db:shop', kind: 'db', label: 'shop', hasChildren: true }] }
          : { nodes: [{ key: `conn:c1/db:shop/${kind}:orders`, kind, label: 'orders', hasChildren: kind !== 'view' }] },
      'tree.details': { title: 'orders', subtitle: 'Collection', items: [] },
      'query.run': (input) => {
        calls.runs.push(input)
        if (input.text) library = { ...library, history: [{ at: 1, query: input.text }, ...library.history] }
        return page(0, orders, true)
      },
      'query.page': (input) => {
        calls.pages.push(input)
        return page(input.offset, input.offset >= 3 ? [{ ...orders[0]!, _id: oid(9) }] : orders, false)
      },
      'query.count': { count: 4, approximate: false, ms: 1 },
      'query.close': null,
      'doc.get': ({ id }) => ({ doc: orders.find((o) => JSON.stringify(o._id) === JSON.stringify(id)) ?? null }),
      'doc.updateField': (input) => {
        calls.updates!.push(input)
        return { matched: 1, modified: 1 }
      },
      'doc.replace': (input) => {
        calls.replaces!.push(input)
        return { matched: 1, modified: 1 }
      },
      'doc.insert': (input) => {
        calls.inserts!.push(input)
        return { insertedIds: [oid(50)] }
      },
      'doc.deleteMany': (input) => {
        calls.deletes!.push(input)
        return { deleted: input.ids.length }
      },
      'history.list': () => library,
      'saved.save': ({ name, query }) => (library = { ...library, saved: [{ name, at: 2, query }] }),
      ...extra
    }
  })
  return { host, calls }
}

/** What the panel remembers in the plugin's storage across tabs (the views chosen last), without
 *  the page's own saved layout, which is kept there too. */
function prefsOf(host: ReturnType<typeof setup>['host']): Record<string, JsonValue> {
  return Object.fromEntries(Object.entries(host.data().storage).filter(([key]) => !key.startsWith('html-panel.')))
}

async function openOrders(host: ReturnType<typeof setup>['host'], kind: 'coll' | 'view' = 'coll', persisted?: MountOptions['persisted']) {
  const view = await mount(panel, { host, persisted })
  const tree = { type: 'Tree' }
  await view.expand(tree, 'conn:c1')
  await view.expand(tree, 'conn:c1/db:shop')
  await onNode(view, `conn:c1/db:shop/${kind}:orders`, kind === 'view' ? 'Open view' : 'Open')
  return view
}

const table = { type: 'Table', label: 'Documents' }
const TAB = tabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' })

/** A finished update job, as `job.poll` answers it. */
const updateJob = (jobId: string, matched: number, modified: number, failed?: string): JobState => ({
  jobId,
  kind: 'update',
  status: failed ? 'failed' : 'done',
  version: 2,
  phase: failed ? 'Failed' : 'Done',
  done: 0,
  total: null,
  unit: 'documents',
  errors: [],
  errorCount: 0,
  ...(failed ? { message: failed } : { result: { kind: 'update', matched, modified } }),
  started: 0,
  ms: 5
})
const RESULT_VIEW = 'mongo-studio.resultView'
const DOC_VIEW = 'mongo-studio.docView'

describe('Copy as JSON', () => {
  /** The orders, with the second one's long values shortened by the worker. */
  const shortened = (): MockRequests => {
    const copies: unknown[] = []
    return {
      copies,
      'query.run': () => ({ queryId: 'q1', offset: 0, docs: orders, truncated: [1], hasMore: false, stoppedForSize: false, ms: 3 }),
      'clipboard.copyDocuments': (input) => {
        copies.push(input)
        return { copied: input.items.length, reread: input.items.filter((i) => i.reread).length, gone: 0 }
      }
    } as MockRequests
  }

  test('copies what the page shows, reading a shortened document again only without a projection', async () => {
    const extra = shortened()
    const copies = (extra as unknown as { copies: { items: { doc: JsonObject; reread?: boolean }[] }[] }).copies
    const { host } = setup(extra)
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(1))])
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Copy 2 documents as JSON')
    assert.deepEqual(copies[0]!.items, [{ doc: orders[0] }, { doc: orders[1], reread: true }])
    assert.ok(view.find({ text: 'Copied 2 documents as JSON.' }))

    // A projection shapes the page: reading the document again would bring back what it removed.
    await view.type({ label: 'Projection' }, '{ status: 1 }', { replace: true })
    await view.press({ text: 'Run' })
    await onRow(view, TAB, { row: JSON.stringify(oid(1)) }, 'Copy as JSON')
    assert.deepEqual(copies[1]!.items, [{ doc: orders[1] }])
    assert.ok(view.find({ text: 'Copied 1 document as JSON. It has long values shortened, as on this page.' }))
  })

  test('a view is copied as its page shows it: its _id need not be unique', async () => {
    const extra = shortened()
    const copies = (extra as unknown as { copies: { items: { reread?: boolean }[] }[] }).copies
    const { host } = setup(extra, 'view')
    const view = await openOrders(host, 'view')
    await onRow(view, TAB, { row: JSON.stringify(oid(1)) }, 'Copy as JSON')
    assert.equal(copies[0]!.items[0]!.reread, undefined)
  })

  test('an open document copies itself, as read whole, with its own JSON setting', async () => {
    const extra = shortened()
    const copies = (extra as unknown as { copies: { items: { doc: JsonObject; reread?: boolean }[]; relaxed: boolean }[] }).copies
    const { host } = setup(extra)
    const view = await openOrders(host)
    await onRow(view, TAB, { row: JSON.stringify(oid(1)) }, 'Open')
    await view.press({ text: 'JSON' })
    await view.toggle({ label: 'Relaxed Extended JSON' })
    const relaxed = view.valueOf({ label: 'Relaxed Extended JSON' })
    await view.press({ text: 'Copy as JSON' })
    assert.deepEqual(copies[0]!.items, [{ doc: orders[1] }], 'not read again: it already is whole')
    assert.equal(copies[0]!.relaxed, relaxed)
    assert.ok(view.find({ text: 'Copied 1 document as JSON.' }))
  })

  test('an open document shortens long strings, and shows them on demand', async () => {
    const poly = 'BG06m79C0z24M7'.repeat(300)
    const { host } = setup({ 'doc.get': () => ({ doc: { ...orders[0]!, flexipoly: [poly] } }) })
    const view = await openOrders(host)
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Open')
    await view.press({ text: 'JSON' })
    const code = (): string => view.find({ type: 'CodeView', label: 'Document as Extended JSON' })!.props.code as string
    assert.equal(code().includes(poly), false)
    assert.ok(code().includes('… [4,080 more characters]'))
    assert.ok(view.find({ text: /^1 long value is shortened here\. Copy as JSON copies it whole\.$/ }))
    await view.toggle({ label: 'Show long values in full' })
    assert.ok(code().includes(poly))
  })

  test('the JSON view folds to one line per document, and unfolds', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await view.press({ text: 'JSON' })
    const json = view.find({ type: 'CodeView', label: 'Documents as Extended JSON' })!
    const v = view.editorOf(json)
    const folds = (): number => {
      let n = 0
      foldedRanges(v.state).between(0, v.state.doc.length, () => void n++)
      return n
    }
    const button = (label: string) => [...json.element!.querySelectorAll('.ms-fold-actions button')].find((b) => b.textContent === label)!
    await view.click(button('Level 2'))
    assert.equal(folds(), 3, 'one fold per document')
    assert.deepEqual([...v.dom.querySelectorAll('.cm-foldPlaceholder')].map((p) => p.textContent), ['… 6 fields …', '… 6 fields …', '… 6 fields …'])
    await view.click(button('Unfold all'))
    assert.equal(folds(), 0)
  })

  test('a header sort orders the selection, the copies and the JSON view as the table shows them', async () => {
    const extra = shortened()
    const copies = (extra as unknown as { copies: { items: { doc: JsonObject }[] }[] }).copies
    const { host } = setup(extra)
    const view = await openOrders(host)
    await view.sort(table, 'total')
    await view.sort(table, 'total')
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(2))])
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Copy 2 documents as JSON')
    assert.deepEqual(copies[0]!.items.map((i) => i.doc._id), [oid(2), oid(0)])
    await view.press({ text: 'JSON' })
    assert.ok(view.find({ text: /^Sorted by total, descending/ }), 'the other views say so too')
    const code = view.find({ type: 'CodeView' })!.props.code as string
    assert.ok(code.indexOf(oid(2).$oid as string) < code.indexOf(oid(0).$oid as string))
    await view.press({ text: 'Copy page as JSON' })
    assert.deepEqual(copies[1]!.items.map((i) => i.doc._id), [oid(2), oid(1), oid(0)])
  })

  test('the JSON view copies the whole page', async () => {
    const extra = shortened()
    const copies = (extra as unknown as { copies: { items: unknown[] }[] }).copies
    const { host } = setup(extra)
    const view = await openOrders(host)
    await view.press({ text: 'JSON' })
    await view.press({ text: 'Copy page as JSON' })
    assert.equal(copies[0]!.items.length, 3)
    assert.ok(view.find({ text: /^Copied 3 documents as JSON\./ }))
  })
})

describe('notice places', () => {
  test('a notice shows in its own place, or at the top of a tab that has no such place', () => {
    assert.equal(noticePlace({ at: 'results' }, COLLECTION_PLACES), 'results')
    assert.equal(noticePlace({ at: 'builder' }, COLLECTION_PLACES), 'builder')
    assert.equal(noticePlace({}, COLLECTION_PLACES), 'top')
    assert.equal(noticePlace({ at: 'builder' }, AGGREGATION_PLACES), 'top', 'an aggregation tab has no Query Builder')
    assert.equal(noticePlace({ at: 'view' }, COLLECTION_PLACES), 'top')
  })

  test('a deleted document is reported with the title Done', async () => {
    const { host } = setup({}, 'coll', {}, { confirmDeleteDocs: false })
    const view = await openOrders(host)
    await onRow(view, TAB, { row: JSON.stringify(oid(2)) }, 'Delete document')
    assert.ok(view.findAll({ type: 'Callout' }).some((c) => c.props.title === 'Done'), 'titled Done, not Orca\'s default Tip')
    assert.ok(view.find({ text: /^Deleted 1 document from shop\.orders\.$/ }))
  })
})

describe('collection tabs', () => {
  test("the header says where the tab works, whether its connection is up, and the collection's figures as the tree read them", async () => {
    const { host } = setup({
      'tree.children': ({ key }: { key: string }) =>
        key === 'conn:c1'
          ? { nodes: [{ key: 'conn:c1/db:shop', kind: 'db', label: 'shop', hasChildren: true }] }
          : { nodes: [{ key: 'conn:c1/db:shop/coll:orders', kind: 'coll', label: 'orders', description: '20,000 docs · 9.6 MB · capped', hasChildren: true }] }
    })
    const view = await openOrders(host)
    const header = view.find({ type: 'PageHeader' })!
    assert.equal(header.props.title, 'shop.orders')
    assert.equal(header.props.icon, 'file-text')
    assert.deepEqual(header.props.stats, [{ value: '20,000', label: 'docs' }, { value: '9.6', label: 'MB' }, { label: 'capped' }])
    assert.deepEqual(view.find({ type: 'StatusDot' })!.props, { on: true, label: 'Connected' })
    assert.ok(view.find({ text: 'Local dev' }), 'the place, above the title')
  })

  test('the query and the results are cards; the pages sit in the results footer, the actions in groups', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    assert.ok(document.querySelector('section.ms-section[aria-label=Query] [role=toolbar][aria-label="Query actions"]'))
    const results = document.querySelector<HTMLElement>('section.ms-section[aria-label=Results]')!
    assert.ok(results.querySelector('.ms-section-foot [role=toolbar][aria-label=Pages]'), 'the pages in the footer')
    assert.ok(results.querySelector('.ms-section-actions [role=toolbar][aria-label="Show results as"]'), 'Table, Tree, JSON in the head')
    assert.deepEqual(
      [...document.querySelectorAll('section[aria-label=Query] .ms-btn-group')].map((g) => g.getAttribute('aria-label')),
      ['Look at the query', 'Write', 'The collection']
    )
    assert.ok(view.find({ type: 'Section', label: 'Results' }))
  })

  test('opening a collection runs it and shows a table with the count', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    assert.equal(view.valueOf({ type: 'Tabs' }), tabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }))
    assert.equal(calls.runs.length, 1)
    assert.deepEqual(calls.runs[0]!.spec, { filter: {}, skip: 0, limit: 0 })
    assert.equal(calls.runs[0]!.text, undefined, 'opening is not recorded in the history')
    assert.deepEqual(view.columnsOf(table), ['_id', 'status', 'total', 'qty', 'payment', 'createdAt'])
    const rows = view.find(table)!.props.rows as { cells: Record<string, { text: string; kind: string }> }[]
    const cells = Object.fromEntries(Object.entries(rows[0]!.cells).map(([k, c]) => [k, `${c.kind}: ${c.text}`]))
    assert.deepEqual(cells, {
      _id: 'id: 6542f1a2b3c4d5e6f7a8b900',
      status: 'string: shipped',
      total: 'number: 10.5',
      qty: 'number: 1',
      payment: 'object: {2 fields}',
      createdAt: 'date: 2026-11-16T12:34:56.789Z'
    }, 'each value coloured by its kind')
    const align = Object.fromEntries((view.find(table)!.props.columns as { key: string; align?: string }[]).map((c) => [c.key, c.align ?? 'start']))
    assert.deepEqual(align, { _id: 'start', status: 'start', total: 'end', qty: 'end', payment: 'start', createdAt: 'start' }, 'columns of numbers line up on the right')
    assert.ok(view.find({ text: '1–3 of 4' }))
    assert.ok(view.find({ type: 'Text', text: 'shop.orders' }))
    assert.ok(view.find({ type: 'Text', text: 'Local dev' }), 'under its namespace, the tab names its connection')
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
  })

  test('Enter on a collection in the tree opens it too, once', async () => {
    const { host } = setup()
    const view = await mount(panel, { host })
    await view.expand({ type: 'Tree' }, 'conn:c1')
    await view.expand({ type: 'Tree' }, 'conn:c1/db:shop')
    await view.activateItem({ type: 'Tree' }, 'conn:c1/db:shop/coll:orders')
    await view.select({ type: 'Tabs' }, 'tree')
    await view.activateItem({ type: 'Tree' }, 'conn:c1/db:shop/coll:orders')
    assert.equal(view.valueOf({ type: 'Tabs' }), tabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }))
    assert.equal(view.findAll({ type: 'Tab' }).length, 2)
  })

  test('the query bar parses shell syntax, records history, and points at errors', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, "{ status: 'shipped', _id: { $gt: ObjectId('6542f1a2b3c4d5e6f7a8b900') } ")
    await view.press({ text: 'Run' })
    assert.equal(calls.runs.length, 1, 'nothing runs with a broken filter')
    assert.ok(view.find({ text: /never closed with \} \(line 1, column 1\)/ }))
    await view.type({ label: 'Filter' }, '}')
    await view.type({ label: 'Sort' }, '{ total: -1 }', { submit: true })
    const last = calls.runs.at(-1)!
    assert.deepEqual(last.spec.filter, { status: 'shipped', _id: { $gt: { $oid: '6542f1a2b3c4d5e6f7a8b900' } } })
    assert.deepEqual(last.spec.sort, { total: { $numberInt: '-1' } })
    assert.equal(last.text!.sort, '{ total: -1 }')
    await view.toggle({ type: 'Collapsible', label: 'History and saved queries' })
    assert.equal(view.rowsOf({ type: 'Table', label: 'Recent queries' }).length, 1)
  })

  test('the query bar says what is wrong while typing, but not about text that is only unfinished', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    const full = "{ active: true, _id: ObjectId('6542f1a2b3c4d5e6f7a8b900'), n: -1.5e3, at: { $gte: new Date('2026-01-02') } }"
    for (const c of full) {
      await view.type({ label: 'Filter' }, c)
      assert.equal(view.find({ type: 'Field', label: 'Filter' })!.props.error, undefined, view.valueOf({ label: 'Filter' }) as string)
    }
    await view.type({ label: 'Filter' }, ' ]')
    assert.ok(view.find({ text: /Unexpected "\]" after the value/ }), 'a wrong bracket is reported before running')
    await view.toggle({ type: 'Collapsible', label: 'Collation, skip and limit' })
    await view.type({ label: 'Limit' }, 'x')
    assert.ok(view.find({ text: 'Limit is a whole number, 0 or more.' }))
    assert.equal(calls.runs.length, 1)
  })

  test('the query fields are multi-line boxes: Ctrl+Enter runs, Format lays the text out', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    assert.ok(view.find({ type: 'CodeInput', label: 'Filter' }))
    assert.ok(view.find({ type: 'CodeInput', label: 'Sort' }))
    const hints = view.find({ type: 'KeyHints' })?.element?.textContent ?? ''
    assert.match(hints, /Ctrl\+?Enter\s*Run/, 'the filter shows its shortcuts as keys')
    await view.type({ label: 'Filter' }, "{status:'shipped',total:{$gt:100}}")
    await view.press({ type: 'IconButton', label: 'Format the filter' })
    assert.equal(view.valueOf({ label: 'Filter' }), "{\n  status: 'shipped',\n  total: { $gt: 100 }\n}")
    await view.submit({ label: 'Filter' })
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { status: 'shipped', total: { $gt: { $numberInt: '100' } } })
    assert.equal(calls.runs.at(-1)!.text!.filter, "{\n  status: 'shipped',\n  total: { $gt: 100 }\n}", 'the history keeps it formatted')
    await view.type({ label: 'Sort' }, '{ total: -1')
    await view.press({ type: 'IconButton', label: 'Format the sort' })
    assert.equal(view.valueOf({ label: 'Sort' }), '{ total: -1', 'unclosed text is not reformatted')
    assert.ok(view.find({ text: "Can't format: This { is never closed with } (line 1, column 1)" }))
    assert.deepEqual(view.warnings, [])
    assert.deepEqual(view.errors, [])
  })

  test('Format refuses to pass what the history keeps', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    const ids = Array.from({ length: 140 }, (_, i) => `'${String(i).padStart(24, '0')}'`).join(',')
    await view.type({ label: 'Filter' }, `{ _id: { $in: [${ids}] } }`)
    await view.press({ type: 'IconButton', label: 'Format the filter' })
    assert.ok(view.find({ text: /Formatted, this would be [\d,]+ characters, and the query history keeps up to 4,000\. Left as it is\./ }))
    assert.ok(!(view.valueOf({ label: 'Filter' }) as string).includes('\n'))
  })

  test('paging reads on from the current page', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.press({ label: 'Next page' })
    assert.deepEqual(calls.pages.map((p) => p.offset), [3])
    assert.ok(view.find({ text: '4–4 of 4' }))
    await view.press({ label: 'Previous page' })
    assert.deepEqual(calls.pages.map((p) => p.offset), [3, 0])
  })

  test('a header click orders the rows on screen without a request, until the query runs again', async () => {
    const { total: _, ...noTotal } = orders[0]!
    const shuffled = [orders[1]!, { ...orders[2]!, total: { $numberInt: '9' } }, noTotal]
    const { host, calls } = setup({ 'query.run': (input) => (calls.runs.push(input), { queryId: 'q1', offset: 0, docs: shuffled, truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }) })
    const view = await openOrders(host)
    await view.type({ label: 'Sort' }, '{ qty: -1 }', { submit: true })
    const runs = calls.runs.length
    const page = view.rowsOf(table)
    const keyOf = (n: number) => page[n]
    assert.equal(view.find(table)!.props.sort, undefined, "the query's sort is not a header sort")

    await view.sort(table, 'total')
    // 9 (an int) before 20.5 (a decimal), compared as numbers; the row without a total last.
    assert.deepEqual(view.rowsOf(table), [keyOf(1), keyOf(0), keyOf(2)])
    assert.deepEqual(view.find(table)!.props.sort, { column: 'total', direction: 'asc' })
    await view.sort(table, 'total')
    assert.deepEqual(view.rowsOf(table), [keyOf(0), keyOf(1), keyOf(2)], 'descending, and the missing total still last')
    assert.equal(calls.runs.length, runs, 'no query ran')
    assert.deepEqual(calls.pages, [])
    assert.equal(view.valueOf({ label: 'Sort' }), '{ qty: -1 }', 'the typed sort is untouched')
    assert.ok(view.find({ text: 'Sorted by total, descending, here in the panel.' }))
    await view.press({ text: 'Result order' })
    assert.deepEqual(view.rowsOf(table), page, 'back to the order the query gave, without running it')
    assert.equal(view.find({ text: /^Sorted by/ }), null)
    assert.equal(calls.runs.length, runs)

    await view.sort(table, 'total')
    await view.press({ text: 'Run' })
    assert.equal(view.find(table)!.props.sort, undefined, 'running the query again shows its own order')
    assert.deepEqual(view.rowsOf(table), page)
    assert.deepEqual(view.errors, [])
  })

  test('a header sort says it covers only this page, and paging keeps it', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await view.sort(table, 'total')
    await view.sort(table, 'total')
    assert.ok(view.find({ text: "Sorted by total, descending, within this page only. To sort every result, use the query's Sort." }))
    await view.press({ label: 'Next page' })
    assert.deepEqual(view.find(table)!.props.sort, { column: 'total', direction: 'desc' })
  })

  test('two columns with the same dotted name sort each by its own values', async () => {
    const docs: JsonObject[] = [
      { _id: oid(0), 'a.b': 1, a: { b: 'z' } },
      { _id: oid(1), 'a.b': 2, a: { b: 'y' } },
      { _id: oid(2), 'a.b': 3, a: { b: 'x' } }
    ]
    const { host } = setup({ 'query.run': () => ({ queryId: 'q1', offset: 0, docs, truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }) })
    const view = await openOrders(host)
    const page = view.rowsOf(table)
    await choose(view, tableMenuOf(TAB, { column: 'a' }), 'Show a as columns')
    const keys = view.columnsOf(table)
    assert.deepEqual(keys.slice(0, 2), ['_id', 'a.b'])
    const second = keys[2]!
    assert.notEqual(second, 'a.b', 'the sub-document column gets its own key')
    await view.sort(table, second)
    assert.deepEqual(view.find(table)!.props.sort, { column: second, direction: 'asc' })
    assert.deepEqual(view.rowsOf(table), [page[2], page[1], page[0]], 'by a.b inside a, not the top-level a.b')
    await view.sort(table, second)
    assert.deepEqual(view.find(table)!.props.sort, { column: second, direction: 'desc' }, 'a second click flips it')
  })

  test('a sub-document can be shown as dotted columns', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await choose(view, tableMenuOf(TAB, { column: 'payment' }), 'Show payment as columns')
    assert.deepEqual(view.columnsOf(table), ['_id', 'status', 'total', 'qty', 'payment.method', 'payment.last4', 'createdAt'])
  })

  test('wide documents stay within the columns and keys Orca draws, sub-document columns first', async () => {
    const long = 'x'.repeat(80)
    const wide: JsonObject = { _id: oid(0), options: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`o${i}`, i])), '': 'empty', [long]: 'long', 'options.o1': 'literal' }
    for (let i = 0; i < 30; i++) wide[`f${String(i).padStart(2, '0')}`] = i
    const twin: JsonObject = { ...wide, f00: 'unwound' }
    const { host } = setup({ 'query.run': () => ({ queryId: 'q1', offset: 0, docs: [wide, twin], truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }) })
    const view = await openOrders(host)
    const cols = (): { key: string; label: string }[] => view.find(table)!.props.columns as { key: string; label: string }[]
    assert.equal(cols().length, 32)
    assert.ok(view.find({ text: 'Showing 32 of 35 columns. Tree, JSON and Open show every field.' }))
    assert.ok(cols().some((c) => c.label === '(empty name)'))
    assert.ok(cols().every((c) => c.key.length >= 1 && c.key.length <= 64))

    await choose(view, tableMenuOf(TAB, { column: 'options' }), 'Show options as columns')
    assert.equal(cols().length, 32)
    const labels = cols().map((c) => c.label)
    assert.deepEqual(labels.slice(0, 11), ['_id', ...Array.from({ length: 10 }, (_, i) => `options.o${i}`)], 'the sub-document asked for keeps its columns')
    const keys = cols().map((c) => c.key)
    assert.equal(new Set(keys).size, keys.length, 'a top-level "options.o1" next to options.o1 gets its own key')
    const rows = view.find(table)!.props.rows as { key: string; cells: Record<string, { text: string }> }[]
    assert.deepEqual(rows.map((r) => r.key), [JSON.stringify(oid(0)), '#1'], 'a repeated _id gets its place as a key')
    assert.equal(rows[0]!.cells[keys[labels.indexOf('options.o3')]!]!.text, '3')
    await view.selectRows(table, ['#1'])
    assert.equal(item(tableMenuOf(TAB, { row: '#1' }), 'Edit document').disabled, undefined)
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
  })

  test('field editor: the type is its own choice, and saving sets that path', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await onRow(view, TAB, { row: JSON.stringify(oid(1)), column: 'qty' }, 'Edit field')
    assert.ok(view.find({ type: 'Card', label: 'Edit qty' }))
    assert.equal(view.valueOf({ label: 'Type' }), 'int')
    assert.equal(view.find({ text: 'Save field' })!.disabled, true, 'nothing to save before a change')
    await view.type({ label: 'Value' }, '3000000000', { replace: true })
    assert.ok(view.find({ text: /Use Int64/ }))
    await view.select({ label: 'Type' }, 'long')
    assert.ok(view.find({ text: /changes the type from Int32 to Int64/ }))
    await view.press({ text: 'Save field' })
    assert.deepEqual(calls.updates, [{ ns: { connectionId: 'c1', db: 'shop', collection: 'orders' }, id: oid(1), path: ['qty'], value: { $numberLong: '3000000000' } }])
    assert.ok(view.find({ text: 'Saved qty.' }))
  })

  test('document editor: shell syntax in, replaceOne out; clone inserts without _id', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.activateRow(table, JSON.stringify(oid(0)))
    assert.equal(view.valueOf({ type: 'Tabs' }), docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(0)))
    const text = view.valueOf({ label: 'Document' }) as string
    assert.match(text, /_id: ObjectId\('6542f1a2b3c4d5e6f7a8b900'\)/)
    assert.match(text, /total: NumberDecimal\('10.5'\)/)
    await view.type({ label: 'Document' }, text.replace("status: 'shipped'", "status: 'delivered'"), { replace: true })
    await view.press({ text: 'Save document' })
    const replaced = calls.replaces![0] as { doc: JsonObject; id: JsonValue }
    assert.equal(replaced.doc.status, 'delivered')
    assert.deepEqual(replaced.id, oid(0))

    await onRow(view, TAB, { row: JSON.stringify(oid(2)) }, 'Clone')
    assert.equal(/_id/.test(view.valueOf({ label: 'Document' }) as string), false)
    await view.type({ label: 'Document' }, '{ broken: ', { replace: true })
    assert.equal(view.find({ text: 'Insert' })!.disabled, false, 'text only unfinished is not an error while typing')
    await view.press({ text: 'Insert' })
    assert.deepEqual(calls.inserts, [], 'Insert finds the problem instead of inserting')
    assert.equal(view.find({ text: 'Insert' })!.disabled, true)
    assert.equal((view.find({ label: 'Document' })!.props.diagnostics as unknown[]).length, 1)
    await view.select({ label: 'Syntax' }, 'ejson')
    assert.ok(view.find({ text: /Fix the document before switching/ }))
    await view.type({ label: 'Document' }, '{ status: "copy", n: NumberLong(5) }', { replace: true })
    await view.press({ text: 'Insert' })
    assert.deepEqual((calls.inserts![0] as { docs: JsonObject[] }).docs, [{ status: 'copy', n: { $numberLong: '5' } }])
    assert.ok(view.find({ text: /Inserted a document with _id ObjectId\('6542f1a2b3c4d5e6f7a8b950'\)/ }))
  })

  test('document editor: highlighted in its syntax, with where it stops parsing underlined as it is typed', async () => {
    const { host } = setup({ 'query.fields': () => ({ fields: ['rare.flag'] }) })
    const view = await openOrders(host)
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Edit document')
    const field = (): ReturnType<typeof view.find> => view.find({ type: 'CodeInput', label: 'Document' })
    assert.equal(field()!.props.language, 'javascript')
    assert.equal(field()!.props.lineNumbers, true)
    await view.type({ label: 'Document' }, "{\n  status: 'a'\n  qty: 2\n}", { replace: true })
    assert.deepEqual(field()!.props.diagnostics, [{ from: 18, to: 19, message: 'Expected "," or "}" but found "q"' }], 'the third line, where a comma is missing')
    assert.equal(field()!.props.invalid, true)
    assert.ok(view.find({ text: /line 3, column 3/ }), 'the message under the field says where')
    assert.equal(view.find({ text: 'Save document' })!.disabled, true)

    const v = view.editorOf({ type: 'CodeInput', label: 'Document' })
    assert.ok(v.dom.querySelector('.cm-lineNumbers') && v.dom.querySelector('.cm-foldGutter'), 'line numbers and folding')
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '{ ra' }, selection: { anchor: 4 }, userEvent: 'input.type' })
    await new Promise((resolve) => setTimeout(resolve, 150))
    await view.settled()
    assert.ok(currentCompletions(v.state).some((c) => c.label === 'rare'), "the collection's field names, as a document writes them")
    await view.type({ label: 'Document' }, '{ status: "x" }', { replace: true })
    await view.select({ label: 'Syntax' }, 'ejson')
    assert.equal(field()!.props.language, 'json')
    assert.equal(field()!.props.completions, undefined, 'Extended JSON names are in quotes, where nothing is suggested')
    assert.deepEqual(view.errors, [])
  })

  test('document editor: with checking as you type off, its problem waits for Save', async () => {
    const { host, calls } = setup({}, 'coll', {}, { liveCheck: false })
    const view = await openOrders(host)
    await view.press({ text: 'Insert document' })
    await view.type({ label: 'Document' }, '{ a: 1 b: 2 }', { replace: true })
    assert.deepEqual(view.find({ label: 'Document' })!.props.diagnostics, [])
    assert.equal(view.find({ text: 'Insert' })!.disabled, false)
    await view.press({ text: 'Insert' })
    assert.deepEqual(calls.inserts, [])
    assert.equal((view.find({ label: 'Document' })!.props.diagnostics as unknown[]).length, 1)
    await view.type({ label: 'Document' }, '{ a: 1, b: 2 }', { replace: true })
    assert.deepEqual(view.find({ label: 'Document' })!.props.diagnostics, [], 'a change hides it again')
    await view.press({ text: 'Insert' })
    assert.deepEqual((calls.inserts![0] as { docs: JsonObject[] }).docs, [{ a: { $numberInt: '1' }, b: { $numberInt: '2' } }])
  })

  test('bulk delete names the namespace and count, and waits for the confirmation', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(2))])
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Delete 2 documents')
    assert.ok(view.find({ type: 'Callout', label: 'Delete 2 documents from shop.orders?' }))
    assert.deepEqual(calls.deletes, [])
    await view.press({ text: 'Delete 2 documents' })
    assert.deepEqual((calls.deletes![0] as { ids: JsonValue[] }).ids, [oid(0), oid(2)])
    assert.ok(view.find({ text: 'Deleted 2 documents from shop.orders.' }))
  })

  test('update many: selected rows by _id, previewed before and after, then confirmed', async () => {
    const previews: unknown[] = []
    const { host, calls } = setup({
      'doc.updatePreview': (input) => {
        previews.push(input)
        return {
          count: 2,
          approximate: false,
          sample: { before: orders[0]!, after: { ...orders[0]!, status: 'archived' }, diffs: [{ path: 'status', kind: 'changed', a: "'shipped'", b: "'archived'" }], capped: false },
          ms: 2
        }
      },
      'doc.updateMany': (input) => {
        calls.updates!.push(input)
        return { jobId: 'u1' }
      },
      'job.poll': ({ jobId }) => updateJob(jobId, 2, 1)
    })
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(2))])
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Update 2')
    assert.equal(view.valueOf({ type: 'RadioGroup', label: 'Documents' }), 'selection')
    await view.type({ label: 'Update' }, '{ status: 1 }')
    assert.ok(view.find({ text: /"status" is not an update operator/ }))
    await view.type({ label: 'Update' }, "{ $set: { status: 'archived' } }", { replace: true })
    await view.press({ text: 'Preview' })
    assert.deepEqual(previews, [{ ns: { connectionId: 'c1', db: 'shop', collection: 'orders' }, scope: { kind: 'ids', ids: [oid(0), oid(2)] }, update: { $set: { status: 'archived' } } }])
    assert.ok(view.find({ text: '2 documents would be updated.' }))
    assert.deepEqual(view.rowsOf({ type: 'Table', label: 'Changes to the first document' }), ['d0'])
    assert.deepEqual(calls.updates, [], 'nothing is written by the preview')
    await view.press({ text: 'Update 2 documents' })
    assert.deepEqual(calls.updates, [{ ns: { connectionId: 'c1', db: 'shop', collection: 'orders' }, scope: { kind: 'ids', ids: [oid(0), oid(2)] }, update: { $set: { status: 'archived' } } }])
    assert.ok(view.find({ text: 'Updated shop.orders: 2 matched, 1 modified.' }))
    assert.equal(view.find({ type: 'Card', label: 'Update documents' }), null)
    assert.deepEqual(view.errors, [])
  })

  test('update many: the query reaches every match, and the whole collection asks for its name', async () => {
    const { host, calls } = setup({
      'doc.updatePreview': ({ scope }) => ({ count: scope.kind === 'all' ? 20000 : 7, approximate: scope.kind === 'all', ms: 2 }),
      'doc.updateMany': (input) => {
        calls.updates!.push(input)
        return { jobId: 'u1' }
      },
      'job.poll': ({ jobId }) => updateJob(jobId, 20000, 20000)
    })
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, "{ status: 'pending' }", { submit: true })
    await view.press({ text: 'Update many' })
    assert.equal(view.valueOf({ type: 'RadioGroup', label: 'Documents' }), 'query', 'with no selection it starts on the query')
    await view.type({ label: 'Update' }, '[{ $set: { n: 1 } }]')
    await view.press({ text: 'Preview' })
    assert.ok(view.find({ text: '7 documents would be updated.' }))
    // Changing the scope drops the preview: what runs is always what was previewed.
    await view.select({ type: 'RadioGroup', label: 'Documents' }, 'all')
    assert.equal(view.find({ text: '7 documents would be updated.' }), null)
    await view.press({ text: 'Preview' })
    assert.ok(view.find({ text: 'About 20,000 documents would be updated.' }))
    assert.ok(view.find({ type: 'Callout', label: 'Update every document in shop.orders?' }))
    const run = { type: 'Button', text: 'Update every document' }
    assert.equal(view.find(run)!.props.disabled, true)
    await view.type({ label: 'Type orders to confirm' }, 'order')
    assert.equal(view.find(run)!.props.disabled, true)
    await view.type({ label: 'Type orders to confirm' }, 'orders', { replace: true })
    await view.press(run)
    assert.deepEqual(calls.updates, [{ ns: { connectionId: 'c1', db: 'shop', collection: 'orders' }, scope: { kind: 'all' }, update: [{ $set: { n: { $numberInt: '1' } } }] }])
  })

  test('update many: a date in the update is fixed when typed, so the preview and the run agree', async () => {
    const { host, calls } = setup({
      'doc.updatePreview': { count: 3, approximate: false, ms: 1 },
      'doc.updateMany': (input) => {
        calls.updates!.push(input)
        return { jobId: 'u1' }
      },
      'job.poll': ({ jobId }) => updateJob(jobId, 3, 3)
    })
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, "{ status: 'pending' }", { submit: true })
    await view.press({ text: 'Update many' })
    await view.type({ label: 'Update' }, '{ $set: { at: new Date() } }')
    await view.press({ text: 'Preview' })
    await new Promise((r) => setTimeout(r, 5))
    await view.rerender()
    assert.ok(view.find({ text: '3 documents would be updated.' }), 'the preview stays current as time passes')
    await view.press({ text: 'Update 3 documents' })
    assert.equal(calls.updates!.length, 1)
  })

  test('update many: a refused first document blocks the run, and a failed run needs a new preview', async () => {
    let refuse = true
    const { host, calls } = setup({
      'doc.updatePreview': () => ({
        count: 3,
        approximate: false,
        sample: { before: orders[0]!, diffs: [], capped: false, ...(refuse ? { error: 'Cannot apply $inc to a value of non-numeric type.' } : {}) },
        ms: 1
      }),
      'doc.updateMany': (input) => {
        calls.updates!.push(input)
        return { jobId: 'u1' }
      },
      'job.poll': ({ jobId }) => updateJob(jobId, 0, 0, 'Plan executor error during update.')
    })
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, "{ status: 'pending' }", { submit: true })
    await view.press({ text: 'Update many' })
    await view.type({ label: 'Update' }, '{ $inc: { status: 1 } }')
    await view.press({ text: 'Preview' })
    assert.ok(view.find({ text: /Cannot apply \$inc/ }))
    assert.equal(view.find({ text: 'Update 3 documents' }), null, 'no confirmation while the server refuses it')
    refuse = false
    await view.press({ text: 'Preview again' })
    await view.press({ text: 'Update 3 documents' })
    assert.ok(view.find({ type: 'Callout', label: 'The update failed' }))
    assert.equal(view.find({ text: 'Update 3 documents' }), null, 'the preview is gone: pressing again cannot repeat it')
    assert.ok(view.find({ type: 'Button', text: 'Preview' }))
    assert.equal(calls.updates!.length, 1)
  })

  test('update many: running the query again drops the preview and its confirmation', async () => {
    const { host } = setup({ 'doc.updatePreview': { count: 3, approximate: false, ms: 1 } })
    const view = await openOrders(host)
    await view.press({ text: 'Update many' })
    await view.type({ label: 'Update' }, "{ $set: { a: 1 } }")
    await view.press({ text: 'Preview' })
    await view.type({ label: 'Type orders to confirm' }, 'orders')
    await view.type({ label: 'Filter' }, '{ a: 1 }', { submit: true })
    await view.type({ label: 'Filter' }, '', { replace: true, submit: true })
    assert.equal(view.find({ text: '3 documents would be updated.' }), null)
    assert.equal(view.find({ text: 'Update every document' }), null)
  })

  test('update many is not offered on a read-only connection', async () => {
    const { host } = setup({ 'connections.state': { ...state, connections: [{ ...state.connections[0]!, readOnly: true }] } })
    const view = await openOrders(host)
    assert.equal(view.find({ text: 'Update many' }), null)
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(1))])
    assert.equal(item(tableMenuOf(TAB, { row: JSON.stringify(oid(0)) }), 'Update 2').disabled, 'This connection is read only.')
  })

  test('tree view: fields with types, and Add to query fills the builder', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.press({ text: 'Tree' })
    const tree = { type: 'Tree', label: 'Documents' }
    await view.expand(tree, 'r0')
    const items = view.find(tree)!.props.items as { label: string; children?: { label: string; field: { tag: string } }[] }[]
    assert.deepEqual(items[0]!.children!.slice(0, 3).map((c) => [c.label, c.field.tag]), [
      ['_id: ObjectId(6542f1a2b3c4d5e6f7a8b900)', 'ObjectId'],
      ['status: shipped', 'String'],
      ['total: 10.5', 'Decimal128']
    ])
    await view.selectItem(tree, 'r0/status')
    await onResultItem(view, TAB, 'r0/status', 'Add to the Query Builder')
    await view.press({ text: 'Apply to filter and run' })
    assert.equal(view.valueOf({ label: 'Filter' }), "{ status: 'shipped' }")
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { status: 'shipped' })
  })

  test('table view: columns of the selected rows replace the filter, as equalities or $in, keeping types', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(1))])
    assert.ok(view.find({ text: /their values in the selected rows become the filter/ }))
    await view.select({ label: 'Filter by' }, 'status')
    await view.select({ label: 'Filter by' }, 'total')
    await view.select({ label: 'Filter by' }, 'createdAt')
    assert.ok(view.find({ text: /^\{ status: \{ \$in: \['shipped', 'pending'\] \}, total: \{ \$in: \[NumberDecimal/ }))
    await view.select({ label: 'Filter by' }, 'total')
    await view.press({ text: 'Replace filter' })
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { status: { $in: ['shipped', 'pending'] }, createdAt: { $date: { $numberLong: '1794832496789' } } })
    assert.match(view.valueOf({ label: 'Filter' }) as string, /^\{ status: \{ \$in: \['shipped', 'pending'\] \}, createdAt: ISODate\(/)
  })

  test('table view: Add to filter ANDs onto the filter typed, sub-document columns included', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, '{ qty: { $gte: 1 } }')
    await choose(view, tableMenuOf(TAB, { column: 'payment' }), 'Show payment as columns')
    await view.selectRows(table, [JSON.stringify(oid(2))])
    await view.select({ label: 'Filter by' }, 'payment.method')
    await view.select({ label: 'Filter by' }, 'qty')
    await view.press({ text: 'Add to filter' })
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { $and: [{ qty: { $gte: { $numberInt: '1' } } }, { qty: { $numberInt: '3' }, 'payment.method': 'card' }] })
    assert.equal(view.valueOf({ label: 'Filter' }), "{ $and: [{ qty: { $gte: 1 } }, { qty: 3, 'payment.method': 'card' }] }")
  })

  test('table view: Add to filter keeps the filter as typed, starts from the first match, and says when nothing is new', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, '{ createdAt: { $lt: new Date() } }')
    await view.toggle({ type: 'Collapsible', label: 'Collation, skip and limit' })
    await view.type({ label: 'Skip' }, '100')
    await view.selectRows(table, [JSON.stringify(oid(0))])
    await view.select({ label: 'Filter by' }, 'status')
    await view.press({ text: 'Add to filter' })
    assert.equal(view.valueOf({ label: 'Filter' }), "{ createdAt: { $lt: new Date() }, status: 'shipped' }")
    assert.equal(calls.runs.at(-1)!.spec.skip, 0)
    const runs = calls.runs.length
    await view.selectRows(table, [JSON.stringify(oid(0))])
    await view.press({ text: 'Add to filter' })
    assert.equal(calls.runs.length, runs)
    assert.ok(view.find({ text: 'The filter already has these conditions.' }))
  })

  test('table view: Add to filter with a filter that does not parse says so and runs nothing', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, '{ a: ')
    await view.selectRows(table, [JSON.stringify(oid(0))])
    await view.select({ label: 'Filter by' }, 'status')
    const runs = calls.runs.length
    await view.press({ text: 'Add to filter' })
    assert.equal(calls.runs.length, runs)
    assert.equal(view.valueOf({ label: 'Filter' }), '{ a: ')
  })

  test('table view: rows the page cannot show as stored are refused, not filtered as null', async () => {
    const stub: JsonObject = { _id: oid(7), '(document)': { $msTruncated: { kind: 'object', size: 5000, preview: null } } }
    const docs: JsonObject[] = [orders[0]!, stub, { _id: oid(8), status: 'paid', payment: [{ method: 'card' }] }]
    const { host } = setup({ 'query.run': () => ({ queryId: 'q1', offset: 0, docs, truncated: [1], hasMore: false, stoppedForSize: false, ms: 1 }) })
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(7))])
    await view.select({ label: 'Filter by' }, 'status')
    assert.ok(view.find({ text: /too big to show here/ }))
    assert.equal(view.find({ text: 'Replace filter' })!.props.disabled, true)
    await choose(view, tableMenuOf(TAB, { column: 'payment' }), 'Show payment as columns')
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(8))])
    await view.select({ label: 'Filter by' }, 'status')
    await view.select({ label: 'Filter by' }, 'payment.method')
    assert.ok(view.find({ text: /payment is an array in a selected row/ }))
  })

  test('table view: columns the projection changes cannot be picked', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await view.type({ label: 'Projection' }, "{ status: 1, 'payment.method': 1 }", { submit: true })
    await view.selectRows(table, [JSON.stringify(oid(0))])
    const options = view.find({ label: 'Filter by' })!.props.options as { value: string; label: string; disabled?: boolean }[]
    assert.deepEqual(options.filter((o) => o.disabled).map((o) => o.label), ['total (changed by the projection)', 'qty (changed by the projection)', 'payment (changed by the projection)', 'createdAt (changed by the projection)'])
    assert.deepEqual(options.filter((o) => !o.disabled).map((o) => o.value), ['_id', 'status'])
  })

  test('a read-only view selects several rows to filter by', async () => {
    const { host, calls } = setup({}, 'view')
    const view = await openOrders(host, 'view')
    assert.equal(view.find(table)!.props.selectionMode, 'multiple')
    await view.selectRows(table, [JSON.stringify(oid(0)), JSON.stringify(oid(2))])
    await view.select({ label: 'Filter by' }, '_id')
    await view.press({ text: 'Replace filter' })
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { _id: { $in: [oid(0), oid(2)] } })
  })

  test('JSON view switches between relaxed and canonical Extended JSON', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await view.press({ text: 'JSON' })
    const code = (): string => view.find({ type: 'CodeView' })!.props.code as string
    assert.match(code(), /"qty": 1,/)
    assert.match(code(), /"\$date": "2026-11-16T12:34:56.789Z"/)
    await view.toggle({ label: 'Relaxed Extended JSON' })
    assert.match(code(), /"qty": \{\n\s+"\$numberInt": "1"/)
  })

  test('fields seen and sampled stay suggested, even when a query finds nothing', async () => {
    const samples: unknown[] = []
    const empty: QueryPage = { queryId: 'q2', offset: 0, docs: [], truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }
    const { host } = setup({
      'query.fields': (input) => {
        samples.push(input)
        return { fields: ['_id', 'rare.flag'] }
      },
      'query.run': (input) => (Object.keys(input.spec.filter).length ? empty : { ...empty, queryId: 'q1', docs: orders, hasMore: true })
    })
    const view = await openOrders(host)
    await view.settled()
    assert.deepEqual(samples, [{ ns: { connectionId: 'c1', db: 'shop', collection: 'orders' } }])
    const fieldOptions = () => (view.find({ type: 'Select', label: 'Field' })!.props.options as { value: string }[]).map((o) => o.value)
    await view.toggle({ type: 'Collapsible', label: 'Query Builder' })
    await view.press({ text: 'Condition' })
    assert.ok(fieldOptions().includes('rare.flag'), 'a field only the sample has')
    assert.ok(fieldOptions().includes('status'), 'a field of the page')
    await view.type({ label: 'Filter' }, '{ status: "none" }')
    await view.submit({ label: 'Filter' })
    assert.ok(fieldOptions().includes('status'), 'an empty result keeps the fields seen before')
  })

  test('the filter suggests the fields of the page and the sample, and operators', async () => {
    const { host } = setup({ 'query.fields': () => ({ fields: ['_id', 'rare.flag'] }) })
    const view = await openOrders(host)
    const v = view.editorOf({ type: 'CodeInput', label: 'Filter' })
    const typeKeys = async (text: string): Promise<void> => {
      v.dispatch({ changes: { from: v.state.doc.length, insert: text }, selection: { anchor: v.state.doc.length + text.length }, userEvent: 'input.type' })
      await new Promise((resolve) => setTimeout(resolve, 150))
      await view.settled()
    }
    await typeKeys('{ st')
    assert.ok(currentCompletions(v.state).some((c) => c.label === 'status'), 'a field of the page')
    await typeKeys('atus: 1, ra')
    assert.ok(currentCompletions(v.state).some((c) => c.label === 'rare.flag'), 'a field only the sample has')
    await typeKeys(', total: { $gt')
    assert.deepEqual(currentCompletions(v.state).map((c) => c.label).slice(0, 2), ['$gt', '$gte'], 'the closest first')
  })

  test('no sample for a view, or with the setting off', async () => {
    for (const [kind, settings] of [['view', {}], ['coll', { sampleFields: false }]] as const) {
      const samples: unknown[] = []
      const { host } = setup({ 'query.fields': (input) => (samples.push(input), { fields: [] }) }, kind, {}, settings)
      const view = await openOrders(host, kind)
      await view.settled()
      assert.deepEqual(samples, [], kind)
    }
  })

  test('Query Builder: nested OR, problems per row, and loading a filter back', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.toggle({ type: 'Collapsible', label: 'Query Builder' })
    await view.press({ text: 'Condition' })
    await view.select({ label: 'Field' }, 'status')
    await view.type({ label: 'Value' }, 'shipped')
    await view.press({ text: 'Group' })
    const valueInputs = view.findAll({ label: 'Value' })
    await view.type(valueInputs[1]!, 'nope(1)')
    await view.press({ text: 'Apply to filter and run' })
    assert.ok(view.find({ text: /Unknown name "nope"/ }))
    const before = calls.runs.length
    await view.select(view.findAll({ label: 'Field' })[1]!, 'qty')
    await view.select(view.findAll({ label: 'Operator' })[1]!, 'gte')
    await view.type(view.findAll({ label: 'Value' })[1]!, '2', { replace: true })
    await view.press({ text: 'Apply to filter and run' })
    assert.equal(calls.runs.length, before + 1)
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { status: 'shipped', qty: { $gte: { $numberInt: '2' } } })
    assert.equal(view.valueOf({ label: 'Filter' }), "{ status: 'shipped', qty: { $gte: 2 } }")

    await view.type({ label: 'Filter' }, '{ $expr: { $gt: ["$a", 1] } }', { replace: true })
    await view.press({ text: 'Load from filter' })
    assert.ok(view.find({ text: /can't show/ }))
  })

  test('saved queries: save by name, run from the list', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.type({ label: 'Filter' }, "{ status: 'pending' }")
    await view.toggle({ type: 'Collapsible', label: 'History and saved queries' })
    await view.type({ label: 'Save this query as' }, 'Pending', { submit: true })
    assert.deepEqual(view.rowsOf({ type: 'Table', label: 'Saved queries' }), ['s:Pending'])
    await view.type({ label: 'Filter' }, '', { replace: true })
    await view.activateRow({ type: 'Table', label: 'Saved queries' }, 's:Pending')
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { status: 'pending' })
    assert.equal(view.valueOf({ label: 'Filter' }), "{ status: 'pending' }")
  })

  test('views are read only', async () => {
    const { host } = setup({}, 'view')
    const view = await openOrders(host, 'view')
    assert.ok(view.find({ text: 'View · read only' }))
    assert.equal(view.find({ text: 'Insert document' }), null)
    await view.selectRows(table, [JSON.stringify(oid(0))])
    const menu = tableMenuOf(TAB, { row: JSON.stringify(oid(0)) })
    assert.equal(item(menu, 'Edit document').disabled, "A view's documents can't be edited.")
    assert.equal(item(menu, 'Show in Tree').disabled, undefined)
  })

  test('Open shows one whole document in a tab of its own, and the results stay as they were beside it', async () => {
    const gets: JsonValue[] = []
    const { host, calls } = setup({
      'doc.get': ({ id }) => {
        gets.push(id)
        return { doc: orders.find((o) => JSON.stringify(o._id) === JSON.stringify(id)) ?? null }
      }
    })
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(1))])
    await onRow(view, TAB, { row: JSON.stringify(oid(1)) }, 'Open')
    const docTab = docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(1))
    assert.equal(view.valueOf({ type: 'Tabs' }), docTab)
    assert.deepEqual(view.findAll({ type: 'Tab' }).map((t) => t.props.value), ['tree', TAB, docTab])
    assert.deepEqual(gets, [oid(1)], 'the document is read whole from the server')
    assert.equal(view.find({ label: 'Filter' }), null, 'a document tab has no query')
    assert.ok(view.find({ text: "ObjectId('6542f1a2b3c4d5e6f7a8b901')" }))
    assert.ok(view.find({ text: 'Local dev › shop.orders' }))
    assert.deepEqual(view.find({ type: 'PageHeader' })!.props.stats, [{ value: '6', label: 'fields' }])
    const fields = { type: 'Tree', label: 'Fields' }
    const labels = (): string[] => (view.find(fields)!.props.items as { label: string }[]).map((i) => i.label)
    assert.deepEqual(labels().slice(0, 3), ['_id: ObjectId(6542f1a2b3c4d5e6f7a8b901)', 'status: pending', 'total: 20.5'])
    await view.expand(fields, 'r0/payment')
    const payment = (view.find(fields)!.props.items as { key: string; children?: { label: string }[] }[]).find((i) => i.key === 'r0/payment')!
    assert.deepEqual(payment.children!.map((c) => c.label), ['method: card', 'last4: 1234'])

    await view.press({ text: 'Shell' })
    assert.match(view.find({ type: 'CodeView' })!.props.code as string, /qty: 2,/)
    await view.press({ text: 'JSON' })
    assert.match(view.find({ type: 'CodeView' })!.props.code as string, /"status": "pending"/)

    await view.press({ text: 'Tree' })
    await view.activateItem(fields, 'r0/qty')
    await view.type({ label: 'Value' }, '7', { replace: true })
    const runs = calls.runs.length
    await view.press({ text: 'Save field' })
    assert.deepEqual(calls.updates, [{ ns: { connectionId: 'c1', db: 'shop', collection: 'orders' }, id: oid(1), path: ['qty'], value: { $numberInt: '7' } }])
    assert.equal(gets.length, 3, 'Edit field reads it whole, and saving reads it again')
    assert.ok(view.find({ text: 'Saved qty.' }))
    assert.deepEqual(calls.pages.map((p) => p.offset), [0], 'the results read their page again, in place')

    await view.select({ type: 'Tabs' }, TAB)
    assert.ok(view.find(table))
    assert.deepEqual(view.find(table)!.props.selected, [JSON.stringify(oid(1))], 'the selection stays')
    assert.equal(calls.runs.length, runs, 'the query does not run again')
    assert.equal(view.find({ text: 'Back to results' }), null)
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
  })

  test('deleting a document from its tab asks first; the tab says it is gone and the results drop it', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await onRow(view, TAB, { row: JSON.stringify(oid(2)) }, 'Open')
    await view.press({ text: 'Delete' })
    assert.ok(view.find({ type: 'Callout', label: 'Delete 1 document from shop.orders?' }))
    assert.deepEqual(calls.deletes, [])
    await view.press({ text: 'Delete document' })
    assert.deepEqual((calls.deletes![0] as { ids: JsonValue[] }).ids, [oid(2)])
    assert.ok(view.find({ type: 'EmptyState', label: 'Document deleted' }))
    assert.ok(view.find({ text: 'Deleted 1 document from shop.orders.' }))
    assert.equal(calls.pages.length, 1, 'the results read their page again')
  })

  test('Edit document opens the document in its tab on its editor; the results keep their page', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.activateRow(table, JSON.stringify(oid(0)))
    const docTab = docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(0))
    assert.equal(view.valueOf({ type: 'Tabs' }), docTab, 'a double click or Enter opens the tab')
    assert.ok(view.find({ text: 'Edit document' }))
    assert.equal(view.find({ type: 'Tree', label: 'Fields' }), null, 'the editor takes the place of the document')
    const text = view.valueOf({ label: 'Document' }) as string
    await view.type({ label: 'Document' }, text.replace("status: 'shipped'", "status: 'typed'"), { replace: true })

    await view.select({ type: 'Tabs' }, TAB)
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Edit document')
    assert.equal(view.valueOf({ type: 'Tabs' }), docTab)
    assert.match(view.valueOf({ label: 'Document' }) as string, /status: 'typed'/, 'an editor already open keeps what was typed')
    assert.equal(view.findAll({ type: 'Tab' }).length, 3)

    await view.press({ text: 'Cancel' })
    assert.ok(view.find({ type: 'Tree', label: 'Fields' }), 'Cancel shows the document again')
    assert.equal(view.valueOf({ type: 'Tabs' }), docTab)
    assert.deepEqual(calls.replaces, [])
    assert.deepEqual(view.errors, [])
  })

  test('Insert and Clone open a new document in a tab of its own, which closes once inserted or cancelled', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(1))])
    await view.press({ text: 'Insert document' })
    const tabs = (): string[] => view.findAll({ type: 'Tab' }).map((t) => t.props.value as string)
    assert.equal(tabs().length, 3)
    const draft = tabs()[2]!
    assert.equal(view.valueOf({ type: 'Tabs' }), draft)
    assert.equal(view.findAll({ type: 'Tab' })[2]!.props.label, 'orders · new document')
    assert.ok(view.find({ text: 'Into shop.orders. Leave _id out to have one made.' }))
    await view.press({ text: 'Cancel' })
    assert.deepEqual(tabs(), ['tree', TAB], 'Cancel closes the tab')
    assert.equal(view.valueOf({ type: 'Tabs' }), TAB, 'and shows the results again')

    await onRow(view, TAB, { row: JSON.stringify(oid(2)) }, 'Clone')
    assert.match(view.findAll({ type: 'Tab' })[2]!.props.label as string, /^orders · clone of ObjectId/)
    assert.equal(/_id/.test(view.valueOf({ label: 'Document' }) as string), false)
    await view.type({ label: 'Document' }, '{ status: "copy" }', { replace: true })
    await view.press({ text: 'Insert' })
    assert.deepEqual((calls.inserts![0] as { docs: JsonObject[] }).docs, [{ status: 'copy' }])
    assert.deepEqual(tabs(), ['tree', TAB], 'the tab closes once inserted')
    assert.equal(view.valueOf({ type: 'Tabs' }), TAB)
    assert.ok(view.find({ text: "Inserted a document with _id ObjectId('6542f1a2b3c4d5e6f7a8b950') into shop.orders." }))
    assert.deepEqual(view.find(table)!.props.selected, [JSON.stringify(oid(2))], 'the results keep their selection (the row right-clicked)')
    assert.equal(calls.runs.length, 1, 'and their query: the page is read again in place')
    assert.deepEqual(view.errors, [])
  })

  test('Open adds one tab per document, next to its collection, that edits on its own', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    const collTab = tabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' })
    const docTab = docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(0))
    await view.press({ text: 'Tree' })
    await view.selectItem({ type: 'Tree', label: 'Documents' }, 'r0')
    await onResultItem(view, collTab, 'r0', 'Open')
    assert.equal(view.valueOf({ type: 'Tabs' }), docTab)
    assert.deepEqual(view.findAll({ type: 'Tab' }).map((t) => t.props.value), ['tree', collTab, docTab])
    assert.match(view.findAll({ type: 'Tab' })[2]!.props.label as string, /^orders · ObjectId\('6542f1a2b3c4/)
    assert.equal(view.find({ text: 'Back to results' }), null, 'a tab closes instead of going back')

    await view.press({ text: 'Edit document' })
    const text = view.valueOf({ label: 'Document' }) as string
    await view.type({ label: 'Document' }, text.replace("status: 'shipped'", "status: 'returned'"), { replace: true })
    await view.press({ text: 'Save document' })
    assert.equal((calls.replaces![0] as { doc: JsonObject }).doc.status, 'returned')
    assert.ok(view.find({ text: 'Document saved.' }))
    assert.equal(calls.runs.length, 1, 'the document tab never runs a query')

    await view.select({ type: 'Tabs' }, collTab)
    await view.press({ text: 'Table' })
    await onRow(view, collTab, { row: JSON.stringify(oid(0)) }, 'Open')
    assert.equal(view.findAll({ type: 'Tab' }).length, 3, 'the same document finds its tab again')
    assert.equal(view.valueOf({ type: 'Tabs' }), docTab)

    await view.press({ text: 'Delete' })
    await view.press({ text: 'Delete document' })
    assert.ok(view.find({ type: 'EmptyState', label: 'Document deleted' }))
    await view.press({ label: `Close orders · ${"ObjectId('6542f1a2b3c4d5e6f7a8b900')".slice(0, 24)}` })
    assert.deepEqual(view.findAll({ type: 'Tab' }).map((t) => t.props.value), ['tree', collTab])
    assert.deepEqual(view.errors, [])
  })

  test('a document opens in the view chosen last, and its tab keeps its own', async () => {
    const { host } = setup({}, 'coll', { [DOC_VIEW]: 'json' })
    const view = await openOrders(host)
    const docTab = (n: number): string => docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(n))
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Open')
    assert.match(view.find({ type: 'CodeView' })!.props.code as string, /"status": "shipped"/, 'it opens in the remembered JSON')
    await view.select({ type: 'Tabs' }, TAB)
    await onRow(view, TAB, { row: JSON.stringify(oid(1)) }, 'Open')
    assert.equal(view.valueOf({ type: 'Tabs' }), docTab(1))
    await view.press({ text: 'Tree' })
    assert.equal(host.data().storage[DOC_VIEW], 'tree')
    await view.select({ type: 'Tabs' }, docTab(0))
    assert.match(view.find({ type: 'CodeView' })!.props.code as string, /"status": "shipped"/, 'still JSON, as it was on screen')
    assert.deepEqual(view.errors, [])
  })

  test('a remembered view that is not one any more falls back to Table and Tree', async () => {
    const { host } = setup({}, 'coll', { [RESULT_VIEW]: 'grid', [DOC_VIEW]: 42 })
    const view = await openOrders(host)
    assert.ok(view.find(table))
    await onRow(view, TAB, { row: JSON.stringify(oid(1)) }, 'Open')
    assert.ok(view.find({ type: 'Tree', label: 'Fields' }))
    assert.deepEqual(view.errors, [])
  })

  test('Show in Tree in a read-only view is remembered like pressing Tree', async () => {
    const { host } = setup({}, 'view')
    const view = await openOrders(host, 'view')
    await onRow(view, TAB, { row: JSON.stringify(oid(1)) }, 'Show in Tree')
    assert.ok(view.find({ type: 'Tree', label: 'Documents' }))
    assert.equal(host.data().storage[RESULT_VIEW], 'tree')
  })

  test('in a read-only view, Enter on a row opens the document, with nothing to edit', async () => {
    const { host } = setup({}, 'view')
    const view = await openOrders(host, 'view')
    await view.activateRow(table, JSON.stringify(oid(0)))
    assert.equal(view.valueOf({ type: 'Tabs' }), docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(0)))
    assert.ok(view.find({ type: 'Tree', label: 'Fields' }))
    assert.ok(view.find({ text: 'Read only' }))
    assert.equal(view.find({ text: 'Edit document' }), null)
    assert.equal(view.find({ text: 'Delete' }), null)
    await view.press({ label: /^Close orders · / })
    assert.ok(view.find(table))
  })

  test('a failed query says so in the tab, and closing the tab goes back', async () => {
    const { host } = setup({
      'query.run': () => {
        throw Object.assign(new Error('unknown top level operator: $bogus'), { code: 'action_failed' })
      }
    })
    const view = await openOrders(host)
    assert.ok(view.find({ type: 'Callout', label: 'The query failed' }))
    await view.press({ label: 'Close orders' })
    assert.equal(view.valueOf({ type: 'Tabs' }), 'tree')
    assert.equal(view.findAll({ type: 'Tab' }).length, 1)
  })
})

describe('switching sidebar tabs', () => {
  // Orca ends the panel's run when another sidebar tab is shown; the next run starts from
  // persisted atoms only. The layout save waits for the panel to settle.
  const LAYOUT = 'mongo-studio.layout'
  async function saved(view: Awaited<ReturnType<typeof mount>>): Promise<Record<string, unknown>> {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await view.settled()
    return view.persisted.workspace
  }
  const ordersTab = tabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' })

  test('the next run brings back the tabs, the query and the tree, and runs the query again', async () => {
    const first = setup()
    const before = await openOrders(first.host)
    await before.type({ label: 'Filter' }, "{ status: 'shipped' }")
    await before.press({ text: 'Run' })
    const persisted = await saved(before)
    assert.ok(persisted[LAYOUT])
    assert.ok(!JSON.stringify(persisted[LAYOUT]).includes('6542f1a2'), 'no documents are saved')
    await before.unmount()

    const second = setup()
    const after = await mount(panel, { host: second.host, persisted: { workspace: persisted } })
    await after.settled()
    assert.equal(after.valueOf({ type: 'Tabs' }), ordersTab)
    assert.equal(after.valueOf({ label: 'Filter' }), "{ status: 'shipped' }")
    assert.equal(second.calls.runs.length, 1)
    assert.deepEqual(second.calls.runs[0]!.spec.filter, { status: 'shipped' })
    assert.equal(second.calls.runs[0]!.text, undefined, 'restoring is not recorded in the history')
    assert.ok(after.find({ text: '1–3 of 4' }))
    await after.select({ type: 'Tabs' }, 'tree')
    assert.deepEqual(after.expandedOf({ type: 'Tree' }).filter((k) => k.startsWith('conn:')), ['conn:c1', 'conn:c1/db:shop'])
    assert.deepEqual(after.errors, [])
  })

  test('the first run after an upgrade from 1.3 brings back what its components panel kept, then keeps it itself', async () => {
    const first = setup()
    const before = await openOrders(first.host)
    await before.type({ label: 'Filter' }, "{ status: 'shipped' }")
    await before.press({ text: 'Run' })
    const layout = (await saved(before))[LAYOUT] as JsonValue
    await before.unmount()

    // Nothing in the plugin's storage yet: the worker reads what Orca kept for the old panel.
    const asked: unknown[] = []
    const second = setup({
      'panel.legacyState': (input) => {
        asked.push(input)
        return { plugin: { 'mongo-studio.collapsedRoots': { version: 0, value: [] } }, workspace: { [LAYOUT]: { version: 1, value: layout } } }
      }
    })
    const after = await mount(panel, { host: second.host })
    await after.settled()
    assert.deepEqual(asked, [{ workspace: 'test-workspace' }], 'asked once, for the focused workspace')
    assert.equal(after.valueOf({ type: 'Tabs' }), ordersTab)
    assert.equal(after.valueOf({ label: 'Filter' }), "{ status: 'shipped' }")
    assert.deepEqual(second.calls.runs[0]!.spec.filter, { status: 'shipped' })
    await after.select({ type: 'Tabs' }, 'tree')
    assert.deepEqual(after.expandedOf({ type: 'Tree' }).filter((k) => k.startsWith('conn:')), ['conn:c1', 'conn:c1/db:shop'])
    assert.ok(after.persisted.workspace[LAYOUT], 'kept in the plugin storage from now on')
    assert.deepEqual(after.errors, [])
  })

  test('new tabs and documents open in the views chosen last; restored tabs keep their own', async () => {
    const first = setup()
    const before = await openOrders(first.host)
    const layout = structuredClone(await saved(before))
    await onRow(before, TAB, { row: JSON.stringify(oid(1)) }, 'Open')
    await before.press({ text: 'Shell' })
    await before.select({ type: 'Tabs' }, TAB)
    await before.press({ text: 'JSON' })
    const prefs = prefsOf(first.host)
    assert.equal(prefs[RESULT_VIEW], 'json')
    assert.equal(prefs[DOC_VIEW], 'shell')
    await before.unmount()

    const second = setup()
    const fresh = await openOrders(second.host)
    assert.ok(fresh.find(table), 'without a remembered view, a tab opens as Table')
    await fresh.unmount()

    const third = setup({}, 'coll', prefs)
    const next = await openOrders(third.host)
    assert.equal(next.find(table), null, 'the new tab opens as JSON')
    assert.match(next.find({ type: 'CodeView' })!.props.code as string, /"status": "shipped"/)
    await next.press({ text: 'Table' })
    await onRow(next, TAB, { row: JSON.stringify(oid(1)) }, 'Open')
    assert.match(next.find({ type: 'CodeView' })!.props.code as string, /qty: 2,/, 'the document opens as Shell')
    assert.deepEqual(next.errors, [])
    await next.unmount()

    const fourth = setup({}, 'coll', prefs)
    const restored = await mount(panel, { host: fourth.host, persisted: { workspace: layout } })
    await restored.settled()
    assert.equal(restored.valueOf({ type: 'Tabs' }), ordersTab)
    assert.ok(restored.find(table), 'a restored tab keeps the Table it was saved with')
    assert.deepEqual(restored.errors, [])
    await restored.unmount()
  })

  test('a restored document tab keeps its own view', async () => {
    const first = setup()
    const before = await openOrders(first.host)
    await onRow(before, TAB, { row: JSON.stringify(oid(0)) }, 'Open')
    await before.press({ text: 'JSON' })
    const layout = structuredClone(await saved(before))
    await before.press({ text: 'Shell' })
    const prefs = prefsOf(first.host)
    assert.equal(prefs[DOC_VIEW], 'shell')
    await before.unmount()

    const second = setup({}, 'coll', prefs)
    const after = await mount(panel, { host: second.host, persisted: { workspace: layout } })
    await after.settled()
    assert.equal(after.valueOf({ type: 'Tabs' }), docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(0)))
    assert.match(after.find({ type: 'CodeView' })!.props.code as string, /"status": "shipped"/, 'JSON, as it was saved')
    assert.deepEqual(after.errors, [])
    await after.unmount()
  })

  test('a connection that is no longer open keeps its tabs but does not connect', async () => {
    const first = setup()
    const before = await openOrders(first.host)
    const persisted = await saved(before)
    await before.unmount()

    const closed: ConnectionsState = { ...state, connections: [{ ...state.connections[0]!, connected: false }] }
    let treeReads = 0
    const second = setup({
      'connections.state': closed,
      'tree.children': () => {
        treeReads++
        return { nodes: [] }
      }
    })
    const after = await mount(panel, { host: second.host, persisted: { workspace: persisted } })
    await after.settled()
    assert.equal(after.valueOf({ type: 'Tabs' }), ordersTab)
    assert.equal(second.calls.runs.length, 0)
    assert.equal(treeReads, 0, 'the tree does not open a closed connection')
    assert.ok(after.find({ text: /This connection is not open/ }))
  })

  // Orca stops an idle worker after a few minutes, and every connection closes with it.
  async function afterWorkerStop(resumable: boolean) {
    const first = setup()
    const before = await openOrders(first.host)
    const persisted = await saved(before)
    await before.unmount()
    assert.deepEqual((persisted[LAYOUT] as { open?: string[] }).open, ['c1'])

    let connected = false
    let treeReads = 0
    const conn = () => ({ ...state, connections: [{ ...state.connections[0]!, connected, resumable }] })
    const second = setup({
      'connections.state': conn,
      'tree.children': ({ key }) => {
        treeReads++
        connected = true
        return key === 'conn:c1'
          ? { nodes: [{ key: 'conn:c1/db:shop', kind: 'db', label: 'shop', hasChildren: true }] }
          : { nodes: [{ key: 'conn:c1/db:shop/coll:orders', kind: 'coll', label: 'orders', hasChildren: true }] }
      }
    })
    const after = await mount(panel, { host: second.host, persisted: { workspace: persisted } })
    await after.settled()
    return { after, calls: second.calls, treeReads: () => treeReads }
  }

  test('after the worker stopped, a connection that was open connects again and its tabs run', async () => {
    const { after, calls, treeReads } = await afterWorkerStop(true)
    assert.ok(treeReads() > 0)
    assert.equal(after.valueOf({ type: 'Tabs' }), ordersTab)
    assert.equal(calls.runs.length, 1)
    assert.ok(!after.find({ text: /This connection is not open/ }))
    assert.deepEqual(after.errors, [])
  })

  test('a connection that would need the person (browser sign-in) is not connected again', async () => {
    const { after, calls, treeReads } = await afterWorkerStop(false)
    assert.equal(treeReads(), 0)
    assert.equal(calls.runs.length, 0)
    assert.ok(after.find({ text: /This connection is not open/ }))
  })
})

// The Settings tab itself is tested in panel.test.tsx; these are what each setting does here.
describe('settings', () => {
  test('new tabs start in the chosen view, page size and Extended JSON, whatever was used last', async () => {
    const { host, calls } = setup({}, 'coll', { [RESULT_VIEW]: 'tree', [DOC_VIEW]: 'tree' }, { resultView: 'json', docView: 'shell', pageSize: 20, ejson: 'canonical' })
    const view = await openOrders(host)
    assert.equal(calls.runs[0]!.pageSize, 20)
    const code = view.find({ type: 'CodeView', label: 'Documents as Extended JSON' })!.props.code as string
    assert.match(code, /"\$numberDecimal": "10.5"/, 'canonical keeps the type')
    assert.match(code, /"\$numberInt": "1"/)
    await view.press({ text: 'Table' })
    await onRow(view, TAB, { row: JSON.stringify(oid(0)) }, 'Open')
    assert.ok(view.find({ type: 'CodeView', label: 'Document in shell syntax' }), 'documents open in Shell, not the Tree used last')
    await view.press({ type: 'Button', text: 'JSON' })
    assert.equal(view.valueOf({ type: 'Switch', label: 'Relaxed Extended JSON' }), false)
    assert.deepEqual(view.errors, [])
  })

  test('"Last used" page size and views follow what was chosen last', async () => {
    const { host, calls } = setup({}, 'coll', { [RESULT_VIEW]: 'tree' }, { pageSize: 0 })
    const view = await openOrders(host, 'coll', { plugin: { 'mongo-studio.pageSize': 100 } })
    assert.equal(calls.runs[0]!.pageSize, 100)
    assert.ok(view.find({ type: 'Tree', label: 'Documents' }))
  })

  test('with confirmations off, deleting documents and updating every document go ahead', async () => {
    const { host, calls } = setup({
      'doc.updatePreview': () => ({ count: 4, approximate: false, ms: 2 }),
      'doc.updateMany': (input) => {
        calls.updates!.push(input)
        return { jobId: 'u1' }
      },
      'job.poll': ({ jobId }) => updateJob(jobId, 4, 4)
    }, 'coll', {}, { confirmDeleteDocs: false, confirmByName: false })
    const view = await openOrders(host)
    await onRow(view, TAB, { row: JSON.stringify(oid(2)) }, 'Delete document')
    assert.deepEqual((calls.deletes![0] as { ids: JsonValue[] }).ids, [oid(2)])
    assert.equal(view.find({ type: 'Callout', label: 'Delete 1 document from shop.orders?' }), null)
    assert.ok(view.find({ text: 'Deleted 1 document from shop.orders.' }))
    await view.press({ text: 'Update many' })
    await view.select({ type: 'RadioGroup', label: 'Documents' }, 'all')
    await view.type({ label: 'Update' }, '{ $set: { n: 1 } }')
    await view.press({ text: 'Preview' })
    assert.equal(view.find({ label: 'Type orders to confirm' }), null)
    await view.press({ type: 'Button', text: 'Update every document' })
    assert.equal(calls.updates!.length, 1)
  })

  test('with checking while typing off, errors wait for Run; with Format buttons off, there are none', async () => {
    const { host, calls } = setup({}, 'coll', {}, { liveCheck: false, formatButtons: false })
    const view = await openOrders(host)
    assert.equal(view.find({ type: 'IconButton', label: 'Format the filter' }), null)
    await view.type({ label: 'Filter' }, '{ a: 1 ]')
    assert.equal(view.find({ type: 'Field', label: 'Filter' })!.props.error, undefined)
    await view.submit({ label: 'Filter' })
    assert.ok(view.find({ type: 'Field', label: 'Filter' })!.props.error, 'Run still says what is wrong')
    assert.equal(calls.runs.length, 1)
  })
})

describe('settings: deleting without asking', () => {
  test('shows no confirmation while the deletion runs, and a second press sends nothing', async () => {
    let finish: (() => void) | undefined
    const { host, calls } = setup({
      'doc.deleteMany': (input) => {
        calls.deletes!.push(input)
        return new Promise((resolve) => (finish = () => resolve({ deleted: input.ids.length })))
      }
    }, 'coll', {}, { confirmDeleteDocs: false })
    const view = await openOrders(host)
    await view.selectRows(table, [JSON.stringify(oid(2))])
    const del = item(tableMenuOf(TAB, { row: JSON.stringify(oid(2)) }), 'Delete document')
    const pressing = Promise.resolve(del.run())
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(view.find({ type: 'Callout', label: 'Delete 1 document from shop.orders?' }), null)
    assert.equal(view.find({ text: 'Delete document' }), null, 'nothing to confirm or cancel')
    void Promise.resolve(del.run()).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 0))
    finish!()
    await pressing
    await view.settled()
    assert.equal(calls.deletes!.length, 1)
    assert.ok(view.find({ text: 'Deleted 1 document from shop.orders.' }))
  })
})

// ---- Shell statements and Shell mode: a host with two connections and three collections ----

const barState: ConnectionsState = {
  connections: [
    { id: 'c1', name: 'Local dev', group: '', subtitle: 'localhost', topology: 'replicaSet', connected: true, readOnly: false },
    { id: 'c2', name: 'Staging', group: '', subtitle: 'staging', topology: 'replicaSet', connected: true, readOnly: false }
  ],
  favourites: [],
  secretsProtection: 'os-keyring'
}
const barNs = { connectionId: 'c1', db: 'shop', collection: 'orders' }
const barInt = (n: number) => ({ $numberInt: String(n) })
const barTree = { type: 'Tree', label: 'Connections' }

function barSetup(extra: MockRequests = {}, mode: 'shell' | 'fields' = 'fields') {
  const calls: Record<string, unknown[]> = {}
  const log = (name: string, input: unknown) => {
    ;(calls[name] ??= []).push(input)
  }
  const host = mockHost({
    // Filled-in fields unless a test starts in Shell mode, the default.
    storage: { 'mongo-studio.queryMode': mode },
    requests: {
      'connections.state': barState,
      'tree.children': ({ key }) =>
        key === 'conn:c1' || key === 'conn:c2'
          ? { nodes: [{ key: `${key}/db:shop`, kind: 'db', label: 'shop', hasChildren: true }] }
          : {
              nodes: [
                { key: `${key}/bucket:attachments`, kind: 'bucket', label: 'attachments', hasChildren: true },
                { key: `${key}/coll:orders`, kind: 'coll', label: 'orders', hasChildren: true },
                { key: `${key}/coll:archive`, kind: 'coll', label: 'archive', hasChildren: true }
              ]
            },
      'tree.details': { title: 'x', subtitle: 'Collection', items: [] },
      'query.run': (input) => {
        log('queryRun', input)
        return { queryId: 'q1', offset: 0, docs: [{ _id: barInt(1), a: 1 }, { _id: barInt(2), a: 2 }], truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }
      },
      'query.count': { count: 2, approximate: false, ms: 1 },
      'history.list': { history: [], saved: [] },
      'data.count': (input) => {
        log('count', input)
        return { exists: true, count: 1234, kind: 'collection' }
      },
      ...extra
    }
  })
  return { host, calls }
}

async function barAt(host: ReturnType<typeof barSetup>['host'], key: string) {
  const view = await mount(panel, { host })
  await view.expand(barTree, 'conn:c1')
  await view.expand(barTree, 'conn:c1/db:shop')
  await view.selectItem(barTree, key)
  return view
}

describe('shell statements in the query bar', () => {
  /** The statement from issue #32, as pasted from Compass. */
  const productsAggregate = `db.getCollection("products").aggregate([
  { "$match": { "category": "books", "status": "active",
      "$or": [ { "options.featured": { "$exists": true } }, { "options.on_sale": true } ] } },
  { "$project": { "_id": 0, "title": 1,
      "len": { "$strLenCP": { "$trim": { "input": { "$ifNull": ["$title", ""] } } } } } },
  { "$match": { "len": { "$gt": 40 } } },
  { "$sort": { "len": -1 } }
])`
  const filter = { label: 'Filter' }
  const stages = { type: 'Steps', label: 'Stages' }

  function statements(extra: MockRequests = {}) {
    const s = barSetup({
      'agg.preview': { input: { docs: [], truncated: [], more: false, stoppedForSize: false }, output: { docs: [], truncated: [], more: false, stoppedForSize: false }, ms: 1 },
      'agg.run': { queryId: 'a1', offset: 0, docs: [], truncated: [], hasMore: false, stoppedForSize: false, ms: 1 },
      'agg.count': { count: 0, approximate: false, ms: 1 },
      'pipelines.list': { saved: [] },
      'query.distinct': (input) => {
        ;(s.calls.distinct ??= []).push(input)
        return { values: ['A', 'B'], total: 2, cut: false, ms: 1 }
      },
      'clipboard.copyText': (input) => {
        ;(s.calls.copy ??= []).push(input)
        return null
      },
      ...extra
    })
    return s
  }

  async function orders(host: ReturnType<typeof barSetup>['host']) {
    const view = await barAt(host, 'conn:c1/db:shop/coll:orders')
    await onNode(view, 'conn:c1/db:shop/coll:orders', 'Open')
    return view
  }

  test('find on db.getCollection(...) fills the query bar and runs', async () => {
    const { host, calls } = statements()
    const view = await orders(host)
    await view.type(filter, `db.getCollection("orders").find({ status: 'A' }, { total: 1 }).sort({ at: -1 }).limit(5);`)
    assert.equal(view.find({ type: 'Field', label: 'Filter' })!.props.error, undefined)
    await view.press({ text: 'Run' })
    const run = calls.queryRun!.at(-1) as { ns: unknown; spec: unknown }
    assert.deepEqual(run.ns, barNs)
    assert.deepEqual(run.spec, { filter: { status: 'A' }, projection: { total: barInt(1) }, sort: { at: barInt(-1) }, skip: 0, limit: 5 })
    assert.equal(view.valueOf(filter), "{ status: 'A' }")
    assert.equal(view.valueOf({ label: 'Limit' }), '5')
    assert.deepEqual(view.refusals, [])
  })

  test('an aggregate on another collection asks, then opens its aggregation with every stage', async () => {
    const { host, calls } = statements()
    const view = await orders(host)
    const before = calls.queryRun!.length
    await view.type(filter, productsAggregate)
    await view.press({ text: 'Run' })
    assert.equal(calls.queryRun!.length, before)
    assert.ok(view.find({ text: /It runs an aggregation on shop\.products, and this tab is shop\.orders/ }))
    await view.press({ text: 'Open shop.products' })
    assert.equal(view.rowsOf(stages).length, 4)
    assert.equal(view.find({ text: /The pipeline failed|Unknown name/ }), null)
  })

  test('a statement on another database runs here when asked', async () => {
    const { host, calls } = statements()
    const view = await orders(host)
    await view.type(filter, "db.getSiblingDB('blog').orders.find({ a: 1 })")
    await view.press({ text: 'Run' })
    assert.ok(view.find({ text: /It runs a find on blog\.orders, and this tab is shop\.orders/ }))
    await view.press({ text: 'Use orders' })
    assert.deepEqual((calls.queryRun!.at(-1) as { ns: unknown; spec: { filter: unknown } }).spec.filter, { a: barInt(1) })
    assert.deepEqual((calls.queryRun!.at(-1) as { ns: unknown }).ns, barNs)
    assert.equal(view.find({ text: /It runs a find on blog\.orders/ }), null)
  })

  test('counts and distinct run and say what they found', async () => {
    const { host, calls } = statements()
    const view = await orders(host)
    await view.type(filter, "db.orders.countDocuments({ status: 'A' })", { replace: true, submit: true })
    assert.ok(view.find({ text: 'countDocuments: 2 documents.' }))
    assert.equal(view.valueOf(filter), "{ status: 'A' }")
    await view.type(filter, 'db.orders.estimatedDocumentCount()', { replace: true, submit: true })
    assert.ok(view.find({ text: /estimatedDocumentCount: about 1,234 documents/ }))
    await view.type(filter, "db.orders.distinct('status', { total: { $gt: 5 } })", { replace: true, submit: true })
    assert.deepEqual(calls.distinct!.at(-1), { ns: barNs, field: 'status', filter: { total: { $gt: barInt(5) } } })
    assert.ok(view.find({ text: "distinct('status'): 2 values: 'A', 'B'." }))
  })

  test('writes never run from the query bar: copied for the shell, or an updateMany to Update many', async () => {
    const { host, calls } = statements()
    const view = await orders(host)
    const before = calls.queryRun!.length
    await view.type(filter, 'db.orders.deleteMany({})', { submit: true })
    assert.equal(calls.queryRun!.length, before)
    assert.ok(view.find({ text: 'deleteMany() changes data, so the query bar doesn\'t run it.' }))
    assert.equal(view.find({ type: 'Button', text: 'Open in Update many' }), null)
    await view.press({ text: 'Copy for the Mongo Shell' })
    assert.deepEqual(calls.copy, [{ text: 'db.orders.deleteMany({})' }])
    await view.type(filter, "db.orders.updateMany({ status: 'A' }, { $set: { status: 'B' } })", { replace: true, submit: true })
    await view.press({ text: 'Open in Update many' })
    assert.deepEqual((calls.queryRun!.at(-1) as { spec: { filter: unknown } }).spec.filter, { status: 'A' })
    assert.equal(view.valueOf({ type: 'Textarea', label: 'Update' }), "{\n  $set: {\n    status: 'B'\n  }\n}")
    assert.equal(host.callsOf('doc.updateMany' as never).length, 0)
  })

  test('on a read-only connection a write is not even copied for the shell', async () => {
    const readOnly: ConnectionsState = { ...barState, connections: barState.connections.map((c) => (c.id === 'c1' ? { ...c, readOnly: true } : c)) }
    const { host } = statements({ 'connections.state': readOnly })
    const view = await orders(host)
    await view.type(filter, "db.orders.updateMany({}, { $set: { a: 1 } })", { submit: true })
    assert.equal(view.find({ type: 'Button', text: 'Copy for the Mongo Shell' })!.props.disabled, true)
    assert.equal(view.find({ type: 'Button', text: 'Open in Update many' }), null)
    assert.ok(view.find({ text: /read-only/ }))
  })

  test('a statement that uses variables is refused, and offered to the shell', async () => {
    const { host, calls } = statements()
    const view = await orders(host)
    const before = calls.queryRun!.length
    await view.type(filter, 'db.orders.find({ total: { $gt: minTotal } })', { submit: true })
    assert.equal(calls.queryRun!.length, before)
    assert.ok(view.find({ text: /must be written as a literal value/ }))
    await view.press({ text: 'Copy for the Mongo Shell' })
    assert.deepEqual(calls.copy, [{ text: 'db.orders.find({ total: { $gt: minTotal } })' }])
  })

  test("the aggregation editor's text takes an aggregate statement, and asks before another collection's", async () => {
    const { host } = statements()
    const view = await barAt(host, 'conn:c1/db:shop/coll:orders')
    await onNode(view, 'conn:c1/db:shop/coll:orders', 'Aggregate')
    await view.press({ text: 'Edit as text' })
    const text = { type: 'CodeInput', label: 'Pipeline' }
    await view.type(text, "db.orders.aggregate([{ $match: { a: 1 } }, { $count: 'n' }], { allowDiskUse: true, maxTimeMS: 10 })", { replace: true, submit: true })
    assert.equal(view.rowsOf(stages).length, 2)
    assert.equal(view.valueOf({ label: 'Allow disk use (for big $group and $sort stages)' }), true)
    assert.ok(view.find({ text: /Left out what the aggregation editor doesn't take: maxTimeMS/ }))
    await view.press({ text: 'Edit as text' })
    await view.type(text, productsAggregate, { replace: true, submit: true })
    assert.ok(view.find({ text: /It runs an aggregation on shop\.products/ }))
    await view.press({ text: 'Use orders' })
    assert.equal(view.rowsOf(stages).length, 4)
    assert.equal(view.find(text), null)
  })
})

describe('Shell mode', () => {
  const statement = { type: 'CodeInput', label: 'Statement' }
  // The Shell / Filter, projection, sort switch: the chosen segment is the pressed button.
  const MODE_LABELS = { shell: 'Shell', fields: 'Filter, projection, sort' } as const
  const modeOf = (view: { find(q: object): { props: Record<string, unknown> } | null }) =>
    view.find({ type: 'Button', text: MODE_LABELS.shell })?.props.pressed === true ? 'shell' : 'fields'
  const pickMode = (view: { press(q: object): Promise<unknown> }, mode: keyof typeof MODE_LABELS) => view.press({ type: 'Button', text: MODE_LABELS[mode] })

  async function shellTab(host: ReturnType<typeof barSetup>['host'], collection = 'orders') {
    const view = await barAt(host, `conn:c1/db:shop/coll:${collection}`)
    await onNode(view, `conn:c1/db:shop/coll:${collection}`, 'Open')
    return view
  }

  test('a typo in the statement is an error where it is, not something to run in the Mongo Shell', async () => {
    const { host, calls } = barSetup({}, 'shell')
    const view = await shellTab(host)
    const before = calls.queryRun!.length
    await view.type(statement, 'db.getCollection("orders").find({ a: 1 ]', { replace: true, submit: true })
    assert.equal(calls.queryRun!.length, before)
    assert.ok(view.find({ text: "Column 40: this ] doesn't close the { from column 33." }))
    assert.equal(view.find({ text: 'Copy for the Mongo Shell' }), null)
  })

  test("in Shell mode, the hidden fields' problem shows under the statement", async () => {
    const { host, calls } = barSetup({}, 'shell')
    const view = await shellTab(host)
    const id = tabIdFor(barNs)
    const before = calls.queryRun!.length
    // A sort left broken in Fields mode, run from Shell mode by an action that runs the fields.
    change(id, (t) => ({ text: { ...t.text, sort: '{ at: ' } }))
    await runQuery(id)
    await view.settled()
    assert.equal(calls.queryRun!.length, before)
    assert.ok(view.find({ text: /^The sort doesn't run: .* Switch to Filter, projection, sort to fix it\.$/ }))
  })

  test('a collection tab starts in Shell mode with a find of everything, and runs what is typed', async () => {
    const { host, calls } = barSetup({}, 'shell')
    const view = await shellTab(host)
    assert.equal(modeOf(view), 'shell')
    assert.equal(view.valueOf(statement), 'db.getCollection("orders").find({})')
    assert.equal(view.find({ label: 'Filter' }), null)
    assert.deepEqual((calls.queryRun!.at(-1) as { spec: unknown }).spec, { filter: {}, skip: 0, limit: 0 })
    await view.type(statement, `db.getCollection("orders").find({ status: 'A' }).sort({ at: -1 }).limit(5)`, { replace: true, submit: true })
    assert.deepEqual((calls.queryRun!.at(-1) as { spec: unknown }).spec, { filter: { status: 'A' }, sort: { at: barInt(-1) }, skip: 0, limit: 5 })
    assert.equal(view.valueOf(statement), `db.getCollection("orders").find({ status: 'A' }).sort({ at: -1 }).limit(5)`, 'kept as typed')
    assert.deepEqual(view.refusals, [])
  })

  test('the mode is chosen per tab and remembered for new tabs; the query goes across', async () => {
    const { host, calls } = barSetup({}, 'shell')
    const view = await shellTab(host)
    // Typed but not run: switching takes it to the fields all the same.
    await view.type(statement, `db.getCollection("orders").find({ a: 1 }, { b: 1 })`, { replace: true })
    await pickMode(view, 'fields')
    assert.equal(host.data().storage['mongo-studio.queryMode'], 'fields')
    assert.equal(view.valueOf({ label: 'Filter' }), '{ a: 1 }')
    assert.equal(view.valueOf({ label: 'Projection' }), '{ b: 1 }')
    await view.type({ label: 'Filter' }, '{ a: 2 }', { replace: true })
    await view.type({ label: 'Sort' }, '{ n: -1 }', { submit: true })
    assert.deepEqual((calls.queryRun!.at(-1) as { spec: { filter: unknown } }).spec.filter, { a: barInt(2) })
    await pickMode(view, 'shell')
    assert.equal(view.valueOf(statement), 'db.getCollection("orders").find({ a: 2 }, { b: 1 }).sort({ n: -1 })')
    await pickMode(view, 'fields')
    await view.select({ type: 'Tabs' }, 'tree')
    await onNode(view, 'conn:c1/db:shop/coll:archive', 'Open')
    assert.equal(modeOf(view), 'fields', 'a new tab starts in the mode last chosen')
  })

  test('a count stays as typed after it runs; a statement that is no find leaves the fields as run', async () => {
    const { host } = barSetup({}, 'shell')
    const view = await shellTab(host)
    await view.type(statement, "db.getCollection('orders').countDocuments({ status: 'A' })", { replace: true, submit: true })
    assert.ok(view.find({ text: 'countDocuments: 2 documents.' }))
    assert.equal(view.valueOf(statement), "db.getCollection('orders').countDocuments({ status: 'A' })")
    await pickMode(view, 'fields')
    assert.equal(view.valueOf({ label: 'Filter' }), "{ status: 'A' }")
    await pickMode(view, 'shell')
    await view.type(statement, 'db.orders.getIndexes()', { replace: true })
    await pickMode(view, 'fields')
    assert.ok(view.find({ text: /isn't a find on this collection, so the fields keep the query as last run/ }))
    assert.equal(view.valueOf({ label: 'Filter' }), "{ status: 'A' }")
  })

  test('text that is not a statement says what to write, and runs nothing', async () => {
    const { host, calls } = barSetup({}, 'shell')
    const view = await shellTab(host)
    const before = calls.queryRun!.length
    await view.type(statement, "{ status: 'A' }", { replace: true, submit: true })
    assert.equal(calls.queryRun!.length, before)
    assert.match(String(view.find({ type: 'Field', label: 'Statement' })!.props.error), /Write a statement on db, such as db\.getCollection\("orders"\)\.find\(\{\}\)/)
  })

  test('history and Reset write the statement again', async () => {
    const { host } = barSetup({ 'history.list': { history: [{ at: 1, query: { filter: '{ x: 1 }', projection: '', sort: '', collation: '', skip: '', limit: '3' } }], saved: [] } }, 'shell')
    const view = await shellTab(host)
    await view.type(statement, 'db.orders.find({ y: 2 })', { replace: true, submit: true })
    await view.press({ label: 'Reset the query' })
    assert.equal(view.valueOf(statement), 'db.getCollection("orders").find({})')
  })
})

// What a menu lists is checked on its builder, in the state a right click would find; running an
// item goes through the page: a right click, then a click on the item (see test-menus.ts).
describe('right-click menus on the results', () => {
  const ID = TAB
  const row = (n: number) => JSON.stringify(oid(n))
  const cellMenu = (target: TableMenuTarget): Menu => tableMenuOf(ID, target)
  const copies = (calls: Calls) => (calls.copyText ?? []) as { text: string }[]
  const copying = (calls: Calls): MockRequests => ({ 'clipboard.copyText': (input) => ((calls.copyText ??= []).push(input), null) })

  test("a cell's menu: copy its value, filter by it, and the row's actions", async () => {
    const calls: Calls = { runs: [], pages: [] }
    const { host, calls: seen } = setup(copying(calls))
    const view = await openOrders(host)
    await view.selectRows(table, [row(0)])
    const menu = cellMenu({ row: row(0), column: 'status' })
    assert.deepEqual(labels(menu), [
      'Edit field', '—', 'Copy value', 'Filter by this value', 'Add to the filter', 'Add to the Query Builder', '—',
      'Open', 'Show in Tree', '—', 'Edit document', 'Add field', 'Clone', 'Delete document', '—',
      'Copy as JSON', 'Copy, to paste into another collection'
    ])
    await choose(view, menu, 'Copy value')
    assert.deepEqual(copies(calls), [{ text: 'shipped' }])
    await choose(view, cellMenu({ row: row(0), column: 'total' }), 'Copy value')
    assert.equal(copies(calls)[1]!.text, "NumberDecimal('10.5')")

    await choose(view, cellMenu({ row: row(0), column: 'status' }), 'Filter by this value')
    assert.deepEqual(seen.runs.at(-1)!.spec.filter, { status: 'shipped' })
    assert.equal(view.valueOf({ label: 'Filter' }), "{ status: 'shipped' }")
    await view.selectRows(table, [row(0)])
    await choose(view, cellMenu({ row: row(0), column: 'qty' }), 'Add to the filter')
    assert.equal(view.valueOf({ label: 'Filter' }), "{ status: 'shipped', qty: 1 }")
  })

  test("a cell's Edit field edits the field its column shows; _id, a missing field and several rows can't", async () => {
    const docs: JsonObject[] = [orders[0]!, { _id: oid(1), status: 'pending' }]
    const { host } = setup({ 'query.run': () => ({ queryId: 'q1', offset: 0, docs, truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }) })
    const view = await openOrders(host)
    await view.selectRows(table, [row(1)])
    assert.equal(item(cellMenu({ row: row(1), column: '_id' }), 'Edit field').disabled, "A document's _id can't be changed.")
    assert.equal(item(cellMenu({ row: row(1), column: 'qty' }), 'Edit field').disabled, 'This document has no qty: Add field adds one.')
    await view.selectRows(table, [row(0), row(1)])
    assert.equal(itemNamed(cellMenu({ row: row(1), column: 'status' }), 'Edit field'), undefined)
    await view.selectRows(table, [row(0)])
    await choose(view, cellMenu({ row: row(0), column: 'status' }), 'Edit field')
    assert.ok(view.find({ type: 'Card', label: 'Edit status' }))
  })

  test('Add to the Query Builder puts the value in a condition, or the values of every selected row', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.selectRows(table, [row(0)])
    await choose(view, cellMenu({ row: row(0), column: 'total' }), 'Add to the Query Builder')
    assert.ok(view.find({ text: 'Added total to the Query Builder. Apply it to the filter to run it.' }))
    await view.selectRows(table, [row(0), row(1), row(2)])
    const menu = cellMenu({ row: row(1), column: 'status' })
    assert.ok(itemNamed(menu, 'Filter by these 2 values'))
    await choose(view, menu, 'Add these 2 values to the Query Builder')
    await view.press({ text: 'Apply to filter and run' })
    assert.deepEqual(calls.runs.at(-1)!.spec.filter, { total: { $numberDecimal: '10.5' }, status: { $in: ['shipped', 'pending'] } })
  })

  test("a row's menu acts on the whole selection, and Delete asks first as its button does", async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.selectRows(table, [row(0), row(2)])
    const menu = cellMenu({ row: row(2) })
    assert.deepEqual(labels(menu), ['Update 2', 'Delete 2 documents', '—', 'Copy 2 documents as JSON', 'Copy, to paste into another collection'])
    await choose(view, menu, 'Delete 2 documents')
    assert.ok(view.find({ type: 'Callout', label: 'Delete 2 documents from shop.orders?' }))
    assert.deepEqual(calls.deletes, [], 'nothing is deleted before confirming')
    await view.press({ text: 'Delete 2 documents' })
    assert.deepEqual(calls.deletes, [{ ns: { connectionId: 'c1', db: 'shop', collection: 'orders' }, ids: [oid(0), oid(2)] }])
    // A row outside the selection is on its own.
    await view.selectRows(table, [row(0)])
    assert.ok(itemNamed(cellMenu({ row: row(1) }), 'Delete document'))
  })

  test('on a read-only connection the writes are greyed out with the reason', async () => {
    const { host } = setup({ 'connections.state': { ...state, connections: [{ ...state.connections[0]!, readOnly: true }] } })
    const view = await openOrders(host)
    await view.selectRows(table, [row(0)])
    const menu = cellMenu({ row: row(0), column: 'status' })
    for (const label of ['Edit document', 'Add field', 'Clone', 'Delete document']) assert.equal(itemNamed(menu, label)!.disabled, 'This connection is read only.')
    assert.equal(itemNamed(menu, 'Filter by this value')!.disabled, undefined)
  })

  test("a column header's menu sorts the page and shows a sub-document as columns", async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await choose(view, cellMenu({ column: 'qty' }), 'Sort descending')
    assert.deepEqual(view.rowsOf(table), [row(2), row(1), row(0)])
    assert.equal(itemNamed(cellMenu({ column: 'qty' }), 'Sort descending')!.disabled, 'Already sorted by qty, descending.')
    await choose(view, cellMenu({ column: 'qty' }), 'Result order')
    assert.deepEqual(view.rowsOf(table), [row(0), row(1), row(2)])
    await choose(view, cellMenu({ column: 'payment' }), 'Show payment as columns')
    assert.ok(view.columnsOf(table).includes('payment.method'))
    await choose(view, cellMenu({ column: 'payment.method' }), 'Show payment as one column')
    assert.ok(view.columnsOf(table).includes('payment'))
  })

  test("a field's menu in the Tree view: copy its path, filter by it, add it to the Query Builder, edit it", async () => {
    const calls: Calls = { runs: [], pages: [] }
    const { host, calls: seen } = setup(copying(calls))
    const view = await openOrders(host)
    await view.press({ text: 'Tree' })
    const tree = { type: 'Tree', label: 'Documents' }
    await view.expand(tree, 'r0')
    await view.expand(tree, 'r0/payment')
    await choose(view, resultTreeMenu(ID, 'r0/payment/method'), 'Copy path')
    assert.deepEqual(copies(calls), [{ text: 'payment.method' }])
    await choose(view, resultTreeMenu(ID, 'r0/payment/method'), 'Add to the Query Builder')
    await view.press({ text: 'Apply to filter and run' })
    assert.deepEqual(seen.runs.at(-1)!.spec.filter, { 'payment.method': 'card' })
    await choose(view, resultTreeMenu(ID, 'r0/status'), 'Filter by this value')
    assert.deepEqual(seen.runs.at(-1)!.spec.filter, { status: 'shipped' })
    assert.equal(itemNamed(resultTreeMenu(ID, 'r0/_id'), 'Edit field')!.disabled, "A document's _id can't be changed.")
    await choose(view, resultTreeMenu(ID, 'r0/status'), 'Edit field')
    assert.ok(view.find({ text: /status/ }))
    await choose(view, resultTreeMenu(ID, 'r1'), 'Delete document')
    assert.ok(view.find({ type: 'Callout', label: 'Delete 1 document from shop.orders?' }))
  })

  test("a cell the page can't read has nothing to copy or add, as Filter by already says", async () => {
    const stub = { _id: oid(5), '(document)': { $msTruncated: { kind: 'object', size: 20_000_000, preview: null } } }
    const docs: JsonObject[] = [orders[0]!, { _id: oid(1), status: 'pending', payment: [{ method: 'cash' }] }, stub]
    const { host } = setup({ 'query.run': () => ({ queryId: 'q1', offset: 0, docs, truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }) })
    const view = await openOrders(host)
    await choose(view, cellMenu({ row: row(0), column: 'payment' }), 'Show payment as columns')
    await view.selectRows(table, [row(1)])
    let menu = cellMenu({ row: row(1), column: 'payment.method' })
    assert.match(String(item(menu, 'Copy value').disabled), /payment is an array in a selected row/)
    assert.match(String(item(menu, 'Add to the Query Builder').disabled), /payment is an array in a selected row/)
    assert.equal(item(menu, 'Edit field').disabled, 'payment is an array in this document: edit it in the Tree view.')
    await view.selectRows(table, [row(5)])
    menu = cellMenu({ row: row(5), column: 'status' })
    assert.match(String(item(menu, 'Copy value').disabled), /too big to show here/)
    assert.match(String(item(menu, 'Add to the Query Builder').disabled), /too big to show here/)
    assert.equal(item(menu, 'Edit field').disabled, undefined, 'editing reads the whole document first')
  })

  test('a value the projection changes is not added to the Query Builder either', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await view.type({ label: 'Projection' }, "{ total: { $multiply: ['$qty', 2] } }", { replace: true })
    await view.press({ text: 'Run' })
    await view.selectRows(table, [row(0)])
    const reason = 'The projection changes total, so the value shown is not the one stored.'
    assert.equal(item(cellMenu({ row: row(0), column: 'total' }), 'Add to the Query Builder').disabled, reason)
    await view.press({ text: 'Tree' })
    await view.expand({ type: 'Tree', label: 'Documents' }, 'r0')
    assert.equal(item(resultTreeMenu(ID, 'r0/total'), 'Add to the Query Builder').disabled, reason)
  })

  test('a sub-document past the columns drawn is shown as columns from the picker; a drawn one from its cell', async () => {
    const wide: JsonObject = { _id: oid(0), payment: { method: 'card' } }
    for (let i = 0; i < 35; i++) wide[`f${String(i).padStart(2, '0')}`] = i
    wide.zaddress = { city: 'Lyon' }
    const { host } = setup({ 'query.run': () => ({ queryId: 'q1', offset: 0, docs: [wide], truncated: [], hasMore: false, stoppedForSize: false, ms: 1 }) })
    const view = await openOrders(host)
    assert.equal(view.columnsOf(table).includes('zaddress'), false)
    const picker = view.find({ label: 'Show a sub-document as columns' })!
    assert.deepEqual((picker.props.options as { value: string }[]).map((o) => o.value), ['zaddress'], 'only what the table does not draw')
    await view.select(picker, 'zaddress')
    assert.ok(view.columnsOf(table).includes('zaddress.city'))
    await view.selectRows(table, [row(0)])
    await choose(view, cellMenu({ row: row(0), column: 'payment' }), 'Show payment as columns')
    assert.ok(view.columnsOf(table).includes('payment.method'))
    await choose(view, cellMenu({ row: row(0), column: 'zaddress.city' }), 'Show zaddress as one column')
    assert.equal(view.columnsOf(table).includes('zaddress.city'), false)
  })

  test("a field's menu in a document's tab edits and copies: the tab has no query to filter", async () => {
    const calls: Calls = { runs: [], pages: [] }
    const { host } = setup(copying(calls))
    const view = await openOrders(host)
    await view.selectRows(table, [row(1)])
    await choose(view, cellMenu({ row: row(1) }), 'Open')
    const doc = docTabIdFor({ connectionId: 'c1', db: 'shop', collection: 'orders' }, oid(1))
    const menu = documentTreeMenu(doc, treeKey(0, ['status']))
    assert.deepEqual(labels(menu), ['Edit field', '—', 'Copy value', 'Copy path'])
    await choose(view, menu, 'Copy value')
    assert.deepEqual(copies(calls), [{ text: 'pending' }])
  })
})

describe('document tabs and the results they came from', () => {
  const NS = { connectionId: 'c1', db: 'shop', collection: 'orders' }
  const row = (n: number) => JSON.stringify(oid(n))
  const deferredPage = (docs: JsonObject[]): QueryPage => ({ queryId: 'q1', offset: 0, docs, truncated: [], hasMore: false, stoppedForSize: false, ms: 1 })

  test('reading the page again after a write holds paging back, and a write meanwhile reads it once more', async () => {
    let release: (() => void) | undefined
    const pages: number[] = []
    const { host } = setup({
      'query.page': (input) => {
        pages.push(input.offset)
        if (pages.length > 1) return deferredPage(orders)
        return new Promise<QueryPage>((resolve) => (release = () => resolve(deferredPage(orders))))
      }
    })
    const view = await openOrders(host)
    const first = refreshNamespace(NS, [])
    await Promise.resolve()
    assert.equal(tab(TAB)!.loading, true, 'the tab reads as it does when paging: Next waits')
    const second = refreshNamespace(NS, [])
    assert.equal(pages.length, 1, 'never two reads of the same cursor at once')
    release!()
    await Promise.all([first, second])
    await view.settled()
    assert.deepEqual(pages, [0, 0], 'the write made while it read has it read again, after')
    assert.equal(tab(TAB)!.loading, false)
    assert.deepEqual(view.errors, [])
  })

  test("the Tree view's expanded and selected documents follow them when a row before them goes", async () => {
    let gone = false
    const { host } = setup({ 'query.page': () => deferredPage(gone ? orders.slice(1) : orders) })
    const view = await openOrders(host)
    change(TAB, () => ({ resultView: 'tree', treeExpanded: ['r1', 'r2/payment'], treeSelected: 'r2/status' }))
    gone = true
    await refreshNamespace(NS, [])
    assert.deepEqual(tab(TAB)!.treeExpanded, ['r0', 'r1/payment'])
    assert.equal(tab(TAB)!.treeSelected, 'r1/status')
    assert.deepEqual(view.errors, [])
  })

  test("a document's tab marked deleted shows the document again once it is back", async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await onRow(view, TAB, { row: row(0) }, 'Open')
    await view.select({ type: 'Tabs' }, TAB)
    await onRow(view, TAB, { row: row(0) }, 'Delete document')
    await view.press({ text: 'Delete document' })
    await view.select({ type: 'Tabs' }, docTabIdFor(NS, oid(0)))
    assert.ok(view.find({ type: 'EmptyState', label: 'Document deleted' }))
    // The stand-in still finds it, as a document inserted again with the same _id would be.
    await view.press({ label: 'Read the document again' })
    assert.equal(view.find({ type: 'EmptyState', label: 'Document deleted' }), null)
    assert.ok(view.find({ type: 'Tree', label: 'Fields' }))
    await view.select({ type: 'Tabs' }, TAB)
    await view.activateRow(table, row(0))
    assert.ok(view.find({ text: 'Edit document' }), 'and opens on its editor again')
  })

  test("Edit document on a row keeps a field editor already open in the document's tab", async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await onRow(view, TAB, { row: row(0) }, 'Open')
    await view.activateItem({ type: 'Tree', label: 'Fields' }, 'r0/qty')
    await view.type({ label: 'Value' }, '42', { replace: true })
    await view.select({ type: 'Tabs' }, TAB)
    await view.activateRow(table, row(0))
    assert.equal(view.valueOf({ type: 'Tabs' }), docTabIdFor(NS, oid(0)))
    assert.equal(view.valueOf({ label: 'Value' }), '42', 'what was typed is still there')
    assert.equal(view.find({ type: 'CodeInput', label: 'Document' }), null)
    assert.deepEqual(calls.updates, [])
  })

  test('pressing Save twice while it saves inserts the document once', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await view.press({ text: 'Insert document' })
    const draft = view.valueOf({ type: 'Tabs' }) as string
    await view.type({ label: 'Document' }, '{ a: 1 }', { replace: true })
    await Promise.all([saveDocument(draft), saveDocument(draft)])
    await view.settled()
    assert.equal(calls.inserts!.length, 1)
  })

  test('a clone inserted after the tab it came from closed says so in the collection tab', async () => {
    const { host, calls } = setup()
    const view = await openOrders(host)
    await onRow(view, TAB, { row: row(2) }, 'Open')
    const docTab = docTabIdFor(NS, oid(2))
    await view.press({ text: 'Clone' })
    const draft = view.valueOf({ type: 'Tabs' }) as string
    closeTab(docTab)
    await view.select({ type: 'Tabs' }, draft)
    await view.press({ text: 'Insert' })
    assert.equal(calls.inserts!.length, 1)
    assert.equal(view.valueOf({ type: 'Tabs' }), TAB)
    assert.ok(view.find({ text: /^Inserted a document with _id ObjectId\('6542f1a2b3c4d5e6f7a8b950'\) into shop.orders\.$/ }))
    assert.equal(tab(draft), undefined)
  })

  test('a new document in front when the panel goes comes back as the tab it was opened from', async () => {
    const { host } = setup()
    const view = await openOrders(host)
    await view.press({ text: 'Insert document' })
    await new Promise((resolve) => setTimeout(resolve, 400))
    await view.settled()
    const layout = structuredClone(view.persisted.workspace)
    await view.unmount()
    const next = await mount(panel, { host: setup().host, persisted: { workspace: layout } })
    await next.settled()
    assert.equal(next.valueOf({ type: 'Tabs' }), TAB, 'not Connections')
    assert.deepEqual(next.findAll({ type: 'Tab' }).map((t) => t.props.value), ['tree', TAB], 'the draft is not kept')
  })

  test("the syntax switch says why it can't, under the choice, and a failed save is titled Not saved", async () => {
    const { host } = setup({
      'doc.insert': () => {
        throw Object.assign(new Error('E11000 duplicate key error'), { code: 'action_failed' })
      }
    })
    const view = await openOrders(host)
    await view.press({ text: 'Insert document' })
    await view.type({ label: 'Document' }, '{ a: ', { replace: true })
    await view.select({ label: 'Syntax' }, 'ejson')
    assert.ok(view.find({ type: 'Text', text: /^Fix the document before switching/ }))
    assert.equal(view.find({ type: 'Callout' }), null)
    await view.type({ label: 'Document' }, '{ a: 1 }', { replace: true })
    await view.press({ text: 'Insert' })
    assert.ok(view.find({ type: 'Callout', label: 'Not saved' }))
  })
})
