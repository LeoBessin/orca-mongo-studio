// Panel behaviour over a stand-in worker: what the person sees and what reaches the worker.
import { assert, describe, mockHost, mount, test } from './ui/testing'
import type { ConnectionsState, TestReport } from './protocol'
import type { TreeItem } from './ui'
import { emptyConnection, type ConnectionDef, type SecretDraft } from './shared/model'
import * as panel from './panel'
import { item, onNode, onSelected, onTab } from './test-menus'
import { tabMenu } from './panel/tabs-menu'
import { TASKS_TAB } from './panel/tasks-state'
import { itemNamed } from './panel/menu'
import { openSettings, SETTINGS_TAB } from './panel/settings-state'
import { nodeMenu } from './panel/tree-menu'

const emptyState: ConnectionsState = { connections: [], favourites: [], secretsProtection: 'os-keyring' }
const oneConn: ConnectionsState = {
  connections: [{ id: 'c1', name: 'Local dev', group: '', subtitle: 'localhost', topology: 'replicaSet', connected: false, readOnly: false }],
  favourites: [],
  secretsProtection: 'os-keyring'
}

const grouped = (id: string, group: string) => ({ ...oneConn.connections[0]!, id, name: id, group })
/** The group suggestions under the connection form's Group field. */
const offered = (view: { findAll: (q: { type: string }) => { props: Record<string, unknown>; text: string }[] }) =>
  view.findAll({ type: 'Button' }).filter((b) => b.props.icon === 'folder').map((b) => b.text)

describe('connection form', () => {
  test('new connection: shows field errors from the worker, then saves', async () => {
    const saves: { def: ConnectionDef; secrets: SecretDraft }[] = []
    let state = emptyState
    const host = mockHost({
      requests: {
        'connections.state': () => state,
        'connections.save': (input) => {
          saves.push(input)
          if (!input.def.name) return { ok: false, errors: [{ field: 'name', message: 'Give the connection a name.' }] }
          state = { ...oneConn, connections: [{ ...oneConn.connections[0]!, id: 'new', name: input.def.name }] }
          return { ok: true, id: 'new' }
        },
        'tree.details': { title: 'Prod', subtitle: 'Connection', items: [] }
      }
    })
    const view = await mount(panel, { host })
    assert.ok(view.find({ type: 'EmptyState', label: 'No connections yet' }))
    await view.press({ text: 'New connection' })
    assert.equal(view.valueOf({ type: 'Tabs' }), 'form')

    await view.press({ text: 'Save' })
    assert.ok(view.find({ text: 'Give the connection a name.' }))

    await view.type({ label: 'Name' }, 'Prod')
    assert.deepEqual(
      [...document.querySelectorAll('.ms-settings[aria-label="Connection settings"] .ms-coll-trigger[data-row] > .ms-stack > .ms-row > .ms-truncate')].map((t) => t.textContent),
      ['Server', 'Authentication', 'TLS', 'SSH tunnel', 'Advanced'],
      'the sections are rows of one list'
    )
    await view.press({ type: 'Button', text: 'Production' })
    // Authentication starts closed while the method is None.
    await view.toggle({ type: 'Collapsible', label: 'Authentication' })
    await view.select({ label: 'Method' }, 'SCRAM-SHA-256')
    await view.type({ label: 'User name' }, 'app')
    await view.type({ label: 'Password' }, 's3cret')
    await view.press({ text: 'Save' })
    const last = saves.at(-1)!
    assert.equal(last.def.name, 'Prod')
    assert.equal(last.def.environment, 'production')
    assert.equal(last.def.auth.username, 'app')
    assert.equal(last.secrets.password, 's3cret')
    assert.equal(JSON.stringify(last.def).includes('s3cret'), false, 'the password never sits in the definition')
    assert.equal(view.valueOf({ type: 'Tabs' }), 'tree')
    assert.ok(view.find({ text: 'Connection saved.' }))
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
  })

  test('the Group field suggests existing groups, filtered as you type', async () => {
    let saved: ConnectionDef | undefined
    const host = mockHost({
      requests: {
        'connections.state': { ...oneConn, connections: [grouped('a', 'Clients'), grouped('b', 'Staging'), grouped('c', 'Clients'), grouped('d', '')] },
        'connections.save': (input) => {
          saved = input.def
          return { ok: true, id: 'x' }
        },
        'tree.details': { title: 'x', subtitle: 'Connection', items: [] }
      }
    })
    const view = await mount(panel, { host })
    await view.post('ui.navigate', { view: 'new' })
    assert.ok(view.find({ text: 'Existing groups:' }))
    assert.deepEqual(offered(view), ['Clients', 'Staging'])

    await view.type({ label: 'Group' }, 'client')
    assert.ok(view.find({ text: 'Matching groups:' }))
    assert.deepEqual(offered(view), ['Clients'])
    await view.press({ type: 'Button', text: 'Clients' })
    assert.equal(view.valueOf({ label: 'Group' }), 'Clients')
    // With an existing group chosen, the others stay one press away.
    assert.ok(view.find({ text: 'Other groups:' }))
    assert.deepEqual(offered(view), ['Staging'])

    // A new name still makes a new group.
    await view.type({ label: 'Group' }, 'Archive', { replace: true })
    assert.deepEqual(offered(view), [])
    await view.type({ label: 'Name' }, 'Old')
    await view.press({ text: 'Save' })
    assert.equal(saved!.group, 'Archive')
    assert.deepEqual(view.errors, [])
  })

  test('the Group field says how many groups it left out', async () => {
    const many = Array.from({ length: 11 }, (_, i) => grouped(`c${i}`, `G${String(i).padStart(2, '0')}`))
    const view = await mount(panel, { host: mockHost({ requests: { 'connections.state': { ...oneConn, connections: many } } }) })
    await view.post('ui.navigate', { view: 'new' })
    assert.equal(offered(view).length, 8)
    assert.ok(view.find({ text: 'and 3 more; type to narrow them down' }))
  })

  test('editing a connection leaves out a group only it is in', async () => {
    const def = { ...emptyConnection('a', 0), name: 'a', group: 'Clinets' }
    const host = mockHost({
      requests: {
        'connections.state': { ...oneConn, connections: [grouped('a', 'Clinets'), grouped('b', 'Clients'), grouped('c', 'Clients')] },
        'connections.get': { def, secrets: {} },
        'tree.details': { title: 'a', subtitle: 'Connection', items: [] },
        'tree.children': { nodes: [] }
      }
    })
    const view = await mount(panel, { host })
    await view.selectItem({ type: 'Tree' }, 'conn:a')
    await onSelected(view, 'Edit connection')
    await view.type({ label: 'Group' }, 'Cli', { replace: true })
    assert.deepEqual(offered(view), ['Clients'])
  })

  test('picking a group in Connection string mode keeps a half-typed string', async () => {
    const view = await mount(panel, { host: mockHost({ requests: { 'connections.state': { ...oneConn, connections: [grouped('a', 'Clients')] } } }) })
    await view.post('ui.navigate', { view: 'new' })
    await view.press({ type: 'Button', text: 'Connection string' })
    await view.type({ label: 'Connection string' }, 'mongodb://db1:27017/?replicaSet=', { replace: true })
    const typed = view.valueOf({ label: 'Connection string' })
    await view.press({ type: 'Button', text: 'Clients' })
    assert.equal(view.valueOf({ label: 'Group' }), 'Clients')
    assert.equal(view.valueOf({ label: 'Connection string' }), typed)
  })

  test('connection string mode fills the form and moves the password to secrets', async () => {
    let saved: { def: ConnectionDef; secrets: SecretDraft } | undefined
    const host = mockHost({
      requests: {
        'connections.state': emptyState,
        'connections.save': (input) => {
          saved = input
          return { ok: true, id: 'x' }
        },
        'tree.details': { title: 'x', subtitle: 'Connection', items: [] }
      }
    })
    const view = await mount(panel, { host })
    await view.press({ text: 'New connection' })
    await view.type({ label: 'Name' }, 'Cluster')
    await view.press({ type: 'Button', text: 'Connection string' })
    await view.type({ label: 'Connection string' }, 'mongodb://bob:pa%24s@a:1,b:2/shop?replicaSet=rs9&tls=true', { replace: true })
    await view.press({ type: 'Button', text: 'Form' })
    assert.equal(view.valueOf({ label: 'Replica set name' }), 'rs9')
    assert.equal(view.valueOf({ label: 'Use TLS' }), true)
    await view.press({ text: 'Save' })
    assert.equal(saved!.def.topology, 'replicaSet')
    assert.deepEqual(saved!.def.hosts, [{ host: 'a', port: 1 }, { host: 'b', port: 2 }])
    assert.equal(saved!.def.options.defaultDatabase, 'shop')
    assert.equal(saved!.secrets.password, 'pa$s')
  })

  test('a bad connection string says why', async () => {
    const view = await mount(panel, { host: mockHost({ requests: { 'connections.state': emptyState } }) })
    await view.press({ text: 'New connection' })
    await view.press({ type: 'Button', text: 'Connection string' })
    await view.type({ label: 'Connection string' }, 'mysql://nope', { replace: true })
    assert.ok(view.find({ text: /starts with mongodb:\/\// }))
  })

  test('test connection shows each step and its hint', async () => {
    const report: TestReport = {
      ok: false,
      steps: [
        { id: 'dns', title: 'Resolve host names', status: 'ok', ms: 2, detail: 'localhost → 127.0.0.1' },
        { id: 'tcp', title: 'Reach each host', status: 'failed', ms: 1, detail: 'connect ECONNREFUSED', hint: 'Nothing is listening there.' }
      ]
    }
    const host = mockHost({ requests: { 'connections.state': emptyState, 'connections.test': report } })
    const view = await mount(panel, { host })
    await view.press({ text: 'New connection' })
    await view.press({ text: 'Test connection' })
    assert.ok(view.find({ type: 'Callout', label: 'Failed at "Reach each host"' }))
    const steps = view.find({ type: 'Waterfall', label: 'Test steps' })!.props.steps as { title: string; status: string; ms: number; detail: string }[]
    assert.deepEqual(steps.map((s) => [s.title, s.status, s.ms]), [['Resolve host names', 'ok', 2], ['Reach each host', 'failed', 1]])
    assert.match(steps[1]!.detail, /connect ECONNREFUSED Nothing is listening there\./, 'the hint follows the detail')
    const bars = [...document.querySelectorAll<HTMLElement>('.ms-wf-track > i')].map((b) => [b.style.left, b.style.width])
    assert.deepEqual(bars, [['0%', '66.66666666666666%'], ['66.66666666666666%', '33.33333333333333%']], 'each step on one timeline')
  })

  test('saved secrets are write-only and can be forgotten', async () => {
    const def = { ...emptyConnection('c1', 0), name: 'Local dev' }
    def.auth = { ...def.auth, mechanism: 'DEFAULT', username: 'u' }
    let sent: SecretDraft | undefined
    const host = mockHost({
      requests: {
        'connections.state': oneConn,
        'connections.get': { def, secrets: { password: true } },
        'connections.save': (input) => {
          sent = input.secrets
          return { ok: true, id: 'c1' }
        },
        'tree.details': { title: 'Local dev', subtitle: 'Connection', items: [] },
        'tree.children': { nodes: [] }
      }
    })
    const view = await mount(panel, { host })
    await view.selectItem({ type: 'Tree' }, 'conn:c1')
    await onSelected(view, 'Edit connection')
    assert.equal(view.valueOf({ label: 'Password' }), '')
    assert.equal(view.find({ label: 'Password' })?.props.placeholder, 'Saved. Type to replace it.')
    await view.press({ text: 'Forget saved password' })
    await view.press({ text: 'Save' })
    assert.deepEqual(sent, { password: null })
  })
})

describe('connections tree', () => {
  test('expands lazily, shows details, and deletes after confirming', async () => {
    let deleted = ''
    let state = oneConn
    const host = mockHost({
      requests: {
        'connections.state': () => state,
        'tree.children': ({ key }) =>
          key === 'conn:c1'
            ? { nodes: [{ key: 'conn:c1/db:shop', kind: 'db', label: 'shop', description: '3 MB', hasChildren: true }] }
            : { nodes: [{ key: 'conn:c1/db:shop/coll:orders', kind: 'coll', label: 'orders', description: '20,000 docs', hasChildren: true }] },
        'tree.details': ({ key }) =>
          key === 'conn:c1/db:shop'
            ? { title: 'shop', subtitle: 'Database', items: [{ label: 'Collections', value: 11 }] }
            : { title: 'Local dev', subtitle: 'Connection', items: [{ label: 'Status', value: 'not connected' }] },
        'connections.delete': ({ id }) => {
          deleted = id
          state = emptyState
          return null
        }
      }
    })
    const view = await mount(panel, { host })
    const tree = { type: 'Tree' }
    await view.expand(tree, 'conn:c1')
    await view.expand(tree, 'conn:c1/db:shop')
    assert.deepEqual(view.expandedOf(tree).filter((k) => k.startsWith('conn')), ['conn:c1', 'conn:c1/db:shop'])
    await view.selectItem(tree, 'conn:c1/db:shop')
    assert.ok(view.find({ type: 'KeyValue', label: 'shop details' }))
    assert.ok(itemNamed(nodeMenu('conn:c1/db:shop'), 'Add to favourites'))

    await view.selectItem(tree, 'conn:c1')
    assert.ok(itemNamed(nodeMenu('conn:c1'), 'Connect'))
    await onSelected(view, 'Delete connection…')
    assert.ok(view.find({ type: 'Callout', label: 'Delete "Local dev"?' }))
    assert.equal(deleted, '', 'nothing is deleted before confirming')
    await view.press({ text: 'Delete connection' })
    assert.equal(deleted, 'c1')
    assert.ok(view.find({ type: 'EmptyState' }))
  })

  test('a connection shows a dot for its status and its environment and read only as tags; a kind shows as a tag, its figures on the right', async () => {
    const state: ConnectionsState = {
      ...oneConn,
      connections: [
        { ...oneConn.connections[0]!, connected: true, environment: 'production', readOnly: true },
        { ...oneConn.connections[0]!, id: 'c2', name: 'Scratch', group: 'Local' }
      ]
    }
    const host = mockHost({
      requests: {
        'connections.state': state,
        'tree.children': ({ key }) =>
          key === 'conn:c1'
            ? { nodes: [{ key: 'conn:c1/db:shop', kind: 'db', label: 'shop', description: '3 MB', hasChildren: true }] }
            : {
                nodes: [
                  { key: 'conn:c1/db:shop/coll:events', kind: 'coll', label: 'events', description: '3,000 docs · 205 KB · capped', hasChildren: true },
                  { key: 'conn:c1/db:shop/view:gold', kind: 'view', label: 'gold', description: 'view on customers', hasChildren: false }
                ]
              },
        'tree.details': { title: 'x', subtitle: 'Connection', items: [] }
      }
    })
    const view = await mount(panel, { host })
    const tree = { type: 'Tree' }
    await view.expand(tree, 'conn:c1')
    await view.expand(tree, 'conn:c1/db:shop')
    const all = (items: readonly TreeItem[]): TreeItem[] => items.flatMap((i) => [i, ...all(i.children ?? [])])
    const items = all(view.find(tree)!.props.items as TreeItem[])
    const at = (key: string) => items.find((i) => i.key === key)!
    const c1 = at('conn:c1')
    assert.deepEqual([c1.status, c1.tags, c1.description], [{ on: true, label: 'Connected' }, [{ label: 'prod', tone: 'danger' }, { label: 'read only' }], 'localhost'])
    assert.deepEqual(at('conn:c2').status, { on: false, label: 'Not connected' })
    assert.deepEqual(at('conn:c2').tags, [])
    assert.equal(items.find((i) => i.label === 'Local')!.heading, true, 'a group heads its connections')
    assert.deepEqual([at('conn:c1/db:shop').iconTone, at('conn:c1/db:shop/coll:events').iconTone], ['blue', 'accent'])
    assert.deepEqual([at('conn:c1/db:shop/coll:events').tags, at('conn:c1/db:shop/coll:events').description], [[{ label: 'capped' }], '3,000 docs · 205 KB'])
    assert.deepEqual([at('conn:c1/db:shop/view:gold').tags, at('conn:c1/db:shop/view:gold').description], [[{ label: 'view' }], 'on customers'])
    assert.ok(document.querySelector('.ms-treeitem[data-key="conn:c1"] .ms-status-dot[data-on=true]'))
    assert.deepEqual([...document.querySelectorAll('.ms-treeitem[data-key="conn:c1"] .ms-tree-tag')].map((t) => [t.textContent, t.getAttribute('data-tone')]), [['prod', 'danger'], ['read only', 'neutral']])
    assert.deepEqual(view.errors, [])
  })

  test('a failed load shows the reason in the tree', async () => {
    const host = mockHost({
      requests: {
        'connections.state': oneConn,
        'tree.children': () => {
          throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:27017'), { code: 'action_failed' })
        }
      }
    })
    const view = await mount(panel, { host })
    await view.expand({ type: 'Tree' }, 'conn:c1')
    const items = JSON.stringify(view.find({ type: 'Tree' })?.props.items)
    assert.match(items, /ECONNREFUSED/)
  })

  test('the filter keeps matches and their parents', async () => {
    const host = mockHost({
      requests: {
        'connections.state': { ...oneConn, connections: [...oneConn.connections, { id: 'c2', name: 'Atlas', group: 'Clients', subtitle: 'x', topology: 'srv', connected: false, readOnly: false }] }
      }
    })
    const view = await mount(panel, { host })
    await view.type({ label: 'Filter' }, 'atl')
    const items = view.find({ type: 'Tree' })?.props.items as { label: string; children?: { label: string }[] }[]
    assert.deepEqual(items.map((i) => i.label), ['Clients'])
    assert.deepEqual(items[0]!.children!.map((c) => c.label), ['Atlas'])
  })

  test('palette navigation opens the new connection form', async () => {
    const view = await mount(panel, { host: mockHost({ requests: { 'connections.state': oneConn } }) })
    await view.post('ui.navigate', { view: 'new' })
    assert.equal(view.valueOf({ type: 'Tabs' }), 'form')
  })

  test('OIDC sign-in shows a link to open', async () => {
    const view = await mount(panel, { host: mockHost({ requests: { 'connections.state': oneConn } }) })
    await view.post('oidc.signIn', { connectionId: 'c1', name: 'Atlas', url: 'https://idp.example.com/authorize?x=1' })
    assert.ok(view.find({ type: 'Callout', label: 'Sign in to Atlas' }))
    assert.equal(view.find({ type: 'Link' })?.props.href, 'https://idp.example.com/authorize?x=1')
  })
})

describe('import and export', () => {
  test('imports pasted strings and saves the export through the save dialog', async () => {
    let state = emptyState
    const host = mockHost({
      requests: {
        'connections.state': () => state,
        'connections.import': () => {
          state = oneConn
          return { imported: [{ id: 'c1', name: 'Local dev', warnings: [] }], errors: ['Line 2: nope'] }
        },
        'connections.export': { json: '{"format":"mongo-studio.connections"}', count: 1, tasks: 0 }
      },
      results: { 'files.saveAs': { status: 'saved' } }
    })
    const view = await mount(panel, { host })
    await view.press({ label: 'Import connections' })
    await view.type({ label: "Connection strings or an export file's JSON" }, 'mongodb://localhost\nnope')
    await view.press({ type: 'Button', text: 'Import' })
    assert.ok(view.find({ type: 'Callout', label: 'Imported 1 connection' }))
    assert.ok(view.find({ text: 'Line 2: nope' }))
    await view.press({ text: 'Save 1 as JSON…' })
    const [call] = host.callsOf('files.saveAs') as { data: string; suggestedName: string }[]
    assert.equal(call!.suggestedName, 'mongo-studio-connections.json')
    assert.deepEqual(view.refusals, [])
  })

  test('saved tasks go into the export unless left out, and the import names the tasks it brought', async () => {
    const exports: unknown[] = []
    const host = mockHost({
      requests: {
        'connections.state': oneConn,
        'connections.import': { imported: [{ id: 'c1', name: 'Local dev', warnings: [] }], errors: ['The task "B only" was not imported: no connection is named "B".'], tasks: ['Nightly export'] },
        'connections.export': (input) => {
          exports.push(input)
          return { json: '{}', count: 1, tasks: (input as { tasks?: boolean }).tasks === false ? 0 : 2 }
        }
      }
    })
    const view = await mount(panel, { host })
    await view.press({ label: 'Import connections' })
    await view.type({ label: "Connection strings or an export file's JSON" }, '{}')
    await view.press({ type: 'Button', text: 'Import' })
    assert.ok(view.find({ text: 'With 1 saved task: Nightly export.' }))
    assert.ok(view.find({ text: /"B only" was not imported/ }))
    assert.deepEqual(exports.at(-1), { tasks: true })
    assert.ok(view.find({ text: 'Save 1 with 2 tasks as JSON…' }))
    await view.toggle({ type: 'Checkbox', label: 'Include saved tasks' })
    assert.deepEqual(exports.at(-1), { tasks: false })
    assert.ok(view.find({ text: 'Save 1 as JSON…' }))
    assert.deepEqual(view.refusals, [])
  })
})

describe('tips', () => {
  test('Got it puts a tip away in every panel, and Settings shows the tips again', async () => {
    const host = mockHost({ requests: { 'connections.state': oneConn } })
    const view = await mount(panel, { host })
    const tip = { type: 'Tip', label: 'Everything is in the right-click menu' }
    const lines = view.find(tip)!.props.lines as { keys: string[][]; does: string }[]
    assert.deepEqual(lines.map((l) => l.keys), [[['Right-click'], ['Shift', 'F10']], [['Enter']]])
    assert.equal(view.find(tip)!.element!.querySelectorAll('kbd').length, 4, 'each key is a key chip')
    await view.press({ type: 'Button', text: 'Got it' })
    assert.equal(view.find(tip), null)
    assert.deepEqual(host.data().storage['mongo-studio.dismissedTips'], ['connections'])

    await view.press({ type: 'IconButton', label: 'Settings' })
    await view.press({ text: 'Show tips again' })
    assert.deepEqual(host.data().storage['mongo-studio.dismissedTips'], [])
    assert.equal(view.find({ type: 'Button', text: 'Every tip is showing' })!.disabled, true)
    await view.press({ label: 'Close settings' })
    assert.ok(view.find(tip))
    assert.deepEqual(view.errors, [])
  })

  test('a tip put away stays away in the next panel run', async () => {
    const host = mockHost({ storage: { 'mongo-studio.dismissedTips': ['connections'] }, requests: { 'connections.state': oneConn } })
    const view = await mount(panel, { host })
    assert.equal(view.find({ type: 'Tip' }), null)
  })
})

describe('settings tab', () => {
  test('opens from the tree, saves each change as an Orca setting and resets to the defaults', async () => {
    const host = mockHost({ storage: { 'connections.v1': { items: [] } }, requests: { 'connections.state': oneConn } })
    const view = await mount(panel, { host })
    await view.press({ type: 'IconButton', label: 'Settings' })
    assert.equal(view.valueOf({ type: 'Tabs' }), 'settings')
    const reset = { type: 'Button', text: 'Reset to defaults' }
    assert.equal(view.find(reset)!.props.disabled, true, 'nothing to reset yet')
    await view.select({ type: 'Select', label: 'Results view' }, 'json')
    await view.select({ type: 'Select', label: 'Page size' }, '200')
    await view.toggle({ type: 'Checkbox', label: 'Ask before dropping collections and indexes' })
    assert.deepEqual(host.data().settings, { resultView: 'json', pageSize: 200, confirmDrop: false })
    // No waiting between a change and Reset: an older write's echo must not undo a newer one.
    await view.press(reset)
    assert.equal(view.valueOf({ type: 'Select', label: 'Results view' }), 'last')
    assert.equal(view.valueOf({ type: 'Select', label: 'Page size' }), 'last')
    assert.equal(view.valueOf({ type: 'Checkbox', label: 'Ask before dropping collections and indexes' }), true)
    await view.settled()
    assert.equal(view.valueOf({ type: 'Checkbox', label: 'Ask before dropping collections and indexes' }), true, 'still, once every write has landed')
    assert.equal(host.data().settings.pageSize, 0, '"Last used" is stored as 0')
    assert.equal(host.data().settings.confirmDrop, true)
    assert.deepEqual(host.data().storage['connections.v1'], { items: [] }, 'connections are kept apart')
    await view.press({ label: 'Close settings' })
    assert.equal(view.valueOf({ type: 'Tabs' }), 'tree')
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
  })

  test('the same setting changed twice in a row keeps the last change', async () => {
    const host = mockHost({ requests: { 'connections.state': oneConn } })
    const view = await mount(panel, { host })
    await view.post('ui.navigate', { view: 'settings' })
    const box = { type: 'Checkbox', label: 'Format buttons' }
    await view.toggle(box)
    await view.toggle(box)
    await view.toggle(box)
    await view.settled()
    assert.equal(view.valueOf(box), false)
    assert.equal(host.data().settings.formatButtons, false)
  })

  test('starts with the saved settings', async () => {
    const host = mockHost({ settings: { ejson: 'canonical', pageSize: 0 }, requests: { 'connections.state': oneConn } })
    const view = await mount(panel, { host })
    await view.post('ui.navigate', { view: 'settings' })
    assert.equal(view.valueOf({ type: 'Select', label: 'Extended JSON' }), 'canonical')
    assert.equal(view.valueOf({ type: 'Select', label: 'Page size' }), 'last')
    assert.equal(view.find({ type: 'Button', text: 'Reset to defaults' })!.props.disabled, false)
  })

  test('the palette command opens it', async () => {
    const view = await mount(panel, { host: mockHost({ requests: { 'connections.state': oneConn } }) })
    await view.post('ui.navigate', { view: 'settings' })
    assert.equal(view.valueOf({ type: 'Tabs' }), 'settings')
  })

  test('opened while a connection reconnects, it stays in front when the layout comes back', async () => {
    let release: (() => void) | undefined
    const resumable: ConnectionsState = { ...oneConn, connections: [{ ...oneConn.connections[0]!, resumable: true }] }
    const host = mockHost({
      requests: {
        'connections.state': resumable,
        'tree.children': () => new Promise((resolve) => (release = () => resolve({ nodes: [] })))
      }
    })
    const layout = { view: 'tree', order: [], tabs: [], expanded: [], selected: null, open: ['c1'] }
    const mounting = mount(panel, { host, persisted: { workspace: { 'mongo-studio.layout': layout } } })
    // The test can't act while mount waits for the reconnect, so it opens Settings the way the
    // palette command does.
    while (!release) await new Promise((r) => setTimeout(r, 0))
    openSettings()
    release()
    const view = await mounting
    assert.equal(view.valueOf({ type: 'Tabs' }), 'settings')
  })
})

describe("a connection's right-click menu", () => {
  test('Connect, the actions that need a connection greyed out until then, and Delete asks first', async () => {
    let state = oneConn
    let deleted = ''
    const host = mockHost({
      requests: {
        'connections.state': () => state,
        'tree.children': () => {
          state = { ...oneConn, connections: [{ ...oneConn.connections[0]!, connected: true }] }
          return { nodes: [{ key: 'conn:c1/db:shop', kind: 'db', label: 'shop', hasChildren: true }] }
        },
        'tree.details': { title: 'Local dev', subtitle: 'Connection', items: [] },
        'connections.delete': ({ id }) => ((deleted = id), null)
      }
    })
    const view = await mount(panel, { host })
    const menu = nodeMenu('conn:c1')
    assert.equal(itemNamed(menu, 'Refresh')!.disabled, 'Connect first.')
    assert.equal(itemNamed(menu, 'New database…')!.disabled, 'Connect first.')
    await itemNamed(menu, 'Connect')!.run()
    await view.settled()
    assert.deepEqual(view.expandedOf({ type: 'Tree' }).filter((k) => k.startsWith('conn')), ['conn:c1'])
    await view.post('connections.changed', state)
    assert.ok(itemNamed(nodeMenu('conn:c1'), 'Disconnect'))

    await view.selectItem({ type: 'Tree' }, 'conn:c1')
    await itemNamed(nodeMenu('conn:c1'), 'Delete connection…')!.run()
    await view.settled()
    assert.ok(view.find({ type: 'Callout', label: 'Delete "Local dev"?' }))
    assert.equal(deleted, '', 'nothing is deleted before confirming')
    await view.press({ text: 'Delete connection' })
    assert.equal(deleted, 'c1')
  })
})

describe("a group's right-click menu", () => {
  test('Rename group… opens the name under the tree, and Rename sends it', async () => {
    const renames: { from: string; to: string }[] = []
    const host = mockHost({
      requests: {
        'connections.state': { ...oneConn, connections: [grouped('a', 'Clients'), grouped('b', '')] },
        'connections.renameGroup': (input) => ((renames.push(input), null)),
        'tree.details': { title: 'x', subtitle: 'Connection', items: [] }
      }
    })
    const view = await mount(panel, { host })
    assert.ok(view.find({ type: 'Tip', label: 'Everything is in the right-click menu' }))
    await onNode(view, 'group:Clients', 'Rename group…')
    assert.equal(view.valueOf({ label: 'Group name' }), 'Clients')
    await view.type({ label: 'Group name' }, 'Customers', { replace: true })
    await view.press({ text: 'Rename' })
    assert.deepEqual(renames, [{ from: 'Clients', to: 'Customers' }])
    assert.equal(view.find({ label: 'Group name' }), null)
  })
})

describe("the tabs' right-click menu", () => {
  test('closes a tab, the others or those to its right; Connections stays, and so does the tab on screen', async () => {
    const host = mockHost({
      requests: {
        'connections.state': { ...oneConn, connections: [{ ...oneConn.connections[0]!, connected: true }] },
        'tree.children': { nodes: [{ key: 'conn:c1/db:shop', kind: 'db', label: 'shop', hasChildren: true }] },
        'tree.details': { title: 'shop', subtitle: 'Database', items: [] },
        'tasks.list': { tasks: [] },
        'admin.database': { stats: [], documents: 0, collections: [] },
        'profiler.status': { level: 0, slowms: 100, sampleRate: 1 }
      }
    })
    const view = await mount(panel, { host })
    const tabs = () => view.findAll({ type: 'Tab' }).map((t) => t.props.value)
    await view.expand({ type: 'Tree' }, 'conn:c1')
    await view.post('ui.navigate', { view: 'tasks' })
    openSettings()
    await onNode(view, 'conn:c1/db:shop', 'Manage database')
    const shop = view.valueOf({ type: 'Tabs' }) as string
    assert.deepEqual(tabs(), ['tree', TASKS_TAB, SETTINGS_TAB, shop])
    assert.equal(item(tabMenu('tree'), 'Close').disabled, 'Connections always stays open.')

    // The tab on screen stays when it isn't one of those closed.
    await view.select({ type: 'Tabs' }, TASKS_TAB)
    await onTab(view, SETTINGS_TAB, 'Close tabs to the right')
    assert.deepEqual(tabs(), ['tree', TASKS_TAB, SETTINGS_TAB])
    assert.equal(view.valueOf({ type: 'Tabs' }), TASKS_TAB)
    assert.equal(item(tabMenu(SETTINGS_TAB), 'Close tabs to the right').disabled, 'No tab to the right to close.')

    // It goes to the tab right-clicked when it was closed.
    await onTab(view, SETTINGS_TAB, 'Close others')
    assert.deepEqual(tabs(), ['tree', SETTINGS_TAB])
    assert.equal(view.valueOf({ type: 'Tabs' }), SETTINGS_TAB)
    await onTab(view, SETTINGS_TAB, 'Close')
    assert.deepEqual(tabs(), ['tree'])
    assert.equal(view.valueOf({ type: 'Tabs' }), 'tree')
  })
})
