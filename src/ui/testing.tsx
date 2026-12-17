// The panel tests' harness: `mount` starts the real panel page (page.tsx) in happy-dom, over a
// mock `window.orca` (`mockHost`), and finds and drives what it draws. Elements are the panel's
// components (Button, Table, CodeInput…) with their props, found by type, label or text;
// actions go through the DOM as a person's would (a click, typing, a right click), so the tests
// cover the components, CodeMirror and the menus too. The specs (src/panel*.spec.tsx) run with
// `node dev/test-panel.mjs` (`npm test` runs it), which loads this TypeScript and happy-dom.
import { options, type VNode } from 'preact'
import type { OrcaFrameApi } from 'orca/frame'
import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca'
import { DEFAULT_SETTINGS, SETTING_KEYS, storedSetting } from '../shared/settings'
import { CodeInput, CodeView } from './code'
import { EditorView } from './codemirror'
import * as components from './components'
import { focusedWorkspace, startPage, storageKey, type Page, type PanelModule } from './page'
import { changed, keyedAtoms, renderPending } from './store'
import type { Disposable, JsonValue, TableColumn, TableRow, TreeItem } from './types'

export { default as assert } from 'node:assert/strict'
export { afterEach, beforeEach, describe, test } from 'node:test'

// Effects (CodeMirror views are made in one) run at the next task rather than after a paint that
// happy-dom never makes.
options.requestAnimationFrame = (callback) => void setTimeout(callback, 0)

// ---- The host ----

export type HostError = Error & { code: string; retryable: boolean; retryAfterMs?: number }

/** An error as Orca's host or the plugin's worker rejects with. */
export function hostError(code: string, message = code, retryAfterMs?: number): HostError {
  return Object.assign(new Error(message), { code, retryable: code === 'rate_limited' || code === 'unavailable', ...(retryAfterMs === undefined ? {} : { retryAfterMs }) })
}

/** A stand-in for the plugin's worker: each request's answer, or a function of its input (it may
 *  throw `hostError(...)`). An unlisted name rejects with `unknown_method`. */
export type MockRequests = {
  [K in keyof PluginRequests]?: PluginRequestOutput<K> | ((input: PluginRequestInput<K>) => PluginRequestOutput<K> | Promise<PluginRequestOutput<K>>)
} & Record<string, unknown>

export type MockHostOptions = {
  requests?: MockRequests
  /** Answers by method (`files.saveAs`, `workspace.readContext`), over the built-in ones. */
  results?: Record<string, unknown>
  /** What the plugin's storage, settings (in their stored form) and secrets hold first. */
  storage?: Record<string, JsonValue>
  settings?: Record<string, JsonValue>
  secrets?: Record<string, string>
}

/** A call Orca would refuse: a save dialog or a link opened with no press first, an unknown method. */
export type MockHostRefusal = { method: string; code: string; message: string }

export type MockHost = {
  /** Every call that reached the host, in order. */
  readonly calls: readonly { method: string; params: unknown }[]
  readonly refusals: readonly MockHostRefusal[]
  callsOf(method: string): unknown[]
  respond(method: string, result: unknown): void
  /** The plugin's storage, settings and secrets as they are now. */
  data(): { storage: Record<string, JsonValue>; settings: Record<string, JsonValue>; secrets: Record<string, string> }
  /** The frame API the page gets as `window.orca`. */
  readonly frame: OrcaFrameApi
}

/** What the harness drives on a host besides the frame. */
type HostControl = {
  pending(): number
  grant(): void
  revoke(): void
  emitFrame(event: string, payload: unknown): void
  post(event: string, payload: unknown): void
}
const control = new WeakMap<MockHost, HostControl>()

const WORKSPACE = 'test-workspace'
/** The declared settings' defaults, in their stored form, as orca-plugin.json declares them. */
const DECLARED: Record<string, JsonValue> = Object.fromEntries(SETTING_KEYS.map((k) => [k, storedSetting(k, DEFAULT_SETTINGS[k] as never)]))

const copy = <T,>(value: T): T => (value === undefined ? value : (structuredClone(value) as T))

/**
 * A stand-in for Orca's frame API over in-memory storage, settings and secrets, with the
 * plugin's worker answered by `requests`. Writes tell `onDidChange` listeners, the page's own
 * included, as Orca does.
 */
export function mockHost(opts: MockHostOptions = {}): MockHost {
  const calls: { method: string; params: unknown }[] = []
  const refusals: MockHostRefusal[] = []
  const results: Record<string, unknown> = { 'workspace.readContext': { workspaceId: WORKSPACE }, ...opts.results }
  const store = new Map<string, JsonValue>(Object.entries(copy(opts.storage ?? {})))
  const settingValues: Record<string, JsonValue> = copy(opts.settings ?? {})
  const secretValues = new Map<string, string>(Object.entries(opts.secrets ?? {}))
  const storageListeners = new Set<(change: { key: string }) => void>()
  const settingsListeners = new Set<(change: { key: string }) => void>()
  const frameListeners = new Map<string, Set<(payload: unknown) => void>>()
  const pluginListeners = new Map<string, Set<(payload: unknown) => void>>()
  let pending = 0
  let gesture = false

  const track = <T,>(work: () => T | Promise<T>): Promise<T> => {
    pending++
    return new Promise<T>((resolve, reject) => {
      queueMicrotask(() => {
        try {
          Promise.resolve(work()).then(resolve, reject).finally(() => pending--)
        } catch (error) {
          pending--
          reject(error)
        }
      })
    })
  }
  const listen = <F,>(set: Set<F>, listener: F): Disposable => {
    set.add(listener)
    return { dispose: () => void set.delete(listener) }
  }
  const tell = (set: Set<(change: { key: string }) => void>, key: string): void => {
    for (const l of [...set]) queueMicrotask(() => l({ key }))
  }
  const refuse = (method: string, code: string, message: string): never => {
    refusals.push({ method, code, message })
    throw hostError(code, message)
  }
  const needsGesture = (method: string): void => {
    if (!gesture) refuse(method, 'not_permitted', `${method} needs a click or key press first`)
  }
  const on = (map: Map<string, Set<(payload: unknown) => void>>, event: string, handler: (payload: unknown) => void): Disposable => {
    const set = map.get(event) ?? new Set()
    map.set(event, set)
    return listen(set, handler)
  }

  const frame = {
    api: { major: 1, minor: 99 },
    locale: 'en-US',
    host: {
      call: (method: string, params?: unknown) =>
        track(() => {
          calls.push({ method, params })
          if (method in results) return copy(results[method])
          return refuse(method, 'unknown_method', `${method} is not a host method this mock answers`)
        }),
      has: (method: string) => method in results
    },
    on: (event: string, handler: (payload: unknown) => void) => on(frameListeners, event, handler),
    plugin: {
      request: (name: string, input?: unknown) =>
        track(async () => {
          calls.push({ method: 'plugin.request', params: { name, input } })
          const requests = opts.requests ?? {}
          if (!(name in requests)) throw hostError('unknown_method', `No handler for ${name}`)
          const answer = requests[name]
          return copy(typeof answer === 'function' ? await (answer as (i: unknown) => unknown)(copy(input)) : answer)
        }),
      on: (event: string, handler: (payload: unknown) => void) => on(pluginListeners, event, handler)
    },
    storage: {
      get: (key: string) => track(() => (store.has(key) ? copy(store.get(key)!) : null)),
      set: (key: string, value: JsonValue) =>
        track(() => {
          calls.push({ method: 'storage.set', params: { key, value } })
          store.set(key, copy(value))
          tell(storageListeners, key)
          return undefined
        }),
      delete: (key: string) =>
        track(() => {
          store.delete(key)
          tell(storageListeners, key)
          return undefined
        }),
      keys: () => track(() => [...store.keys()]),
      onDidChange: (listener: (change: { key: string }) => void) => listen(storageListeners, listener)
    },
    settings: {
      get: (key?: string) => track(() => (key === undefined ? copy({ ...DECLARED, ...settingValues }) : copy(key in settingValues ? settingValues[key] : DECLARED[key]))),
      set: (key: string, value: JsonValue) =>
        track(() => {
          calls.push({ method: 'settings.set', params: { key, value } })
          settingValues[key] = copy(value)
          tell(settingsListeners, key)
          return undefined
        }),
      onDidChange: (listener: (change: { key: string }) => void) => listen(settingsListeners, listener)
    },
    secrets: {
      get: (key: string) => track(() => secretValues.get(key) ?? null),
      set: (key: string, value: string) => track(() => void secretValues.set(key, value)),
      delete: (key: string) => track(() => void secretValues.delete(key))
    },
    shell: {
      openExternal: (url: string) =>
        track(() => {
          calls.push({ method: 'shell.openExternal', params: { url } })
          needsGesture('shell.openExternal')
          return copy(results['shell.openExternal'] ?? { opened: true })
        })
    },
    files: {
      saveAs: (options: unknown) =>
        track(() => {
          calls.push({ method: 'files.saveAs', params: options })
          needsGesture('files.saveAs')
          return copy(results['files.saveAs'] ?? { status: 'saved' })
        })
    },
    document: {
      get: () => track(() => ({ version: 1, readOnly: false, content: { kind: 'text', text: '' } }))
    }
  }

  const host: MockHost = {
    calls,
    refusals,
    callsOf: (method) => calls.filter((c) => c.method === method).map((c) => c.params),
    respond: (method, result) => {
      results[method] = result
    },
    data: () => ({ storage: copy(Object.fromEntries(store)), settings: copy(settingValues), secrets: Object.fromEntries(secretValues) }),
    frame: frame as unknown as OrcaFrameApi
  }
  const emit = (map: Map<string, Set<(payload: unknown) => void>>, event: string, payload: unknown): void => {
    for (const h of [...(map.get(event) ?? [])]) h(copy(payload))
  }
  control.set(host, {
    pending: () => pending,
    grant: () => {
      gesture = true
    },
    revoke: () => {
      gesture = false
    },
    emitFrame: (event, payload) => emit(frameListeners, event, payload),
    post: (event, payload) => emit(pluginListeners, event, payload)
  })
  return host
}

// ---- Elements ----

/** One of the panel's components as drawn. */
export type TestElement = {
  type: string
  /** The view's `key`, which `testId` matches. */
  key: string | undefined
  /** A control's `label`, or a card's, callout's, collapsible's or empty state's `title`. */
  label: string | undefined
  /** The words a person reads in it, its descendants' included. */
  text: string
  props: Readonly<Record<string, unknown>>
  disabled: boolean
  /** Where it is in the page: its ancestors' keys or places, and types. */
  path: string
  /** Its outermost DOM element. */
  element: HTMLElement | null
}
/** Every field given must match; `text` and `label` match exactly (whitespace folded) or by
 *  RegExp. Finders see what is drawn: not the content of unselected tabs or closed Collapsibles. */
export type TestQuery = { type?: string; text?: string | RegExp; label?: string | RegExp; testId?: string }
type Target = TestElement | TestQuery

type Drawn = TestElement & { children: Drawn[]; parts: (string | Drawn)[] }

/** The components a test can find, by the function that draws them. */
const CATALOG = new Map<unknown, string>()
for (const [name, value] of Object.entries(components)) if (typeof value === 'function' && name !== 'ErrorBoundary') CATALOG.set(value, name)
CATALOG.set(CodeInput, 'CodeInput')
CATALOG.set(CodeView, 'CodeView')

// Preact's own fields on a vnode, as its devtools read them.
type Rendered = VNode & { __k?: (Rendered | null)[] | null; __e?: Node | null }

const fold = (s: string): string => s.replace(/\s+/g, ' ').trim()
const matches = (value: string | undefined, want: string | RegExp): boolean =>
  value !== undefined && (typeof want === 'string' ? fold(value) === fold(want) : want.test(value))

function flatten(children: unknown): unknown[] {
  if (Array.isArray(children)) return children.flatMap(flatten)
  return children === null || children === undefined || children === false || children === true ? [] : [children]
}

/** The props whose words are part of an element's text: what it shows besides its children. Not
 *  `label`, which names a control rather than being read in it. */
const TEXT_PROPS = ['title', 'description', 'content', 'code', 'error', 'alt'] as const

/** The words of a Table's cells, or a Tree's or KeyValue's items: all of them, drawn or not. */
function dataWords(props: Record<string, unknown>): string[] {
  const out: string[] = []
  const queue: unknown[] = [props.rows, props.items].flatMap((x) => (Array.isArray(x) ? x : []))
  for (let x = queue.shift(); x !== undefined; x = queue.shift()) {
    if (typeof x !== 'object' || x === null) continue
    const o = x as Record<string, unknown>
    if (typeof o.cells === 'object' && o.cells !== null) {
      for (const c of Object.values(o.cells)) {
        // A value cell's text, and its tooltip when that is the whole value (an ObjectId's).
        const v = c as { type?: unknown; text?: unknown; title?: unknown } | null
        if (v !== null && typeof v === 'object') out.push(v.type === 'value' ? [v.text, v.title].filter((x) => x !== undefined).join(' ') : '')
        else out.push(String(c ?? ''))
      }
    }
    for (const k of ['label', 'value']) if (o[k] !== undefined && o[k] !== null) out.push(String(o[k]))
    if (Array.isArray(o.children)) queue.push(...o.children)
  }
  return out
}

function textOf(n: Drawn): string {
  if (n.type === 'Tab') return fold(n.label ?? '')
  const own = TEXT_PROPS.map((k) => n.props[k]).filter((v): v is string => typeof v === 'string')
  return fold([...own, ...dataWords(n.props), ...n.parts.map((p) => (typeof p === 'string' ? p : p.text))].join(' '))
}

/** What a component was given to show: the strings and the props objects of the vnodes in its
 *  `children`, to tell them, once drawn, from what the component draws itself. */
type Given = { strings: string[]; props: Set<unknown> }
function given(children: unknown): Given {
  const strings: string[] = []
  const props = new Set<unknown>()
  for (const c of flatten(children)) {
    if (typeof c === 'string' || typeof c === 'number' || typeof c === 'bigint') strings.push(String(c))
    else if (typeof c === 'object' && c !== null && 'props' in c) props.add((c as VNode).props)
  }
  return { strings, props }
}

/**
 * The drawn components under `root`, as a tree. An element's text is its text props and what it
 * was given to show (its children's text), never the words its component draws on its own (a
 * control's label, a Callout's default title). Tabs get a Tab element per tab, holding the
 * selected one's content.
 */
function snapshot(root: HTMLElement): Drawn {
  const top: Drawn = { type: '#root', key: undefined, label: undefined, text: '', props: {}, disabled: false, path: '', element: root, children: [], parts: [] }
  type Owner = { node: Drawn; given: Given }
  const visit = (v: Rendered | null | undefined, owner: Owner, content: boolean, tabs: Map<string, Drawn> | null): void => {
    if (!v || typeof v !== 'object') return
    const kids = v.__k ?? []
    const mine = content || owner.given.props.has(v.props)
    if (v.type === null) {
      const text = String(v.props)
      const at = owner.given.strings.indexOf(text)
      if (mine || at >= 0) {
        if (!mine) owner.given.strings.splice(at, 1)
        owner.node.parts.push(text)
      }
      return
    }
    if (typeof v.type === 'string') {
      const props = v.props as Record<string, unknown>
      // The selected tab's content: under its Tab element.
      if (props.role === 'tabpanel' && tabs && typeof v.key === 'string' && tabs.has(v.key)) {
        const tab = tabs.get(v.key)!
        const inTab: Owner = { node: tab, given: given(tab.props.children) }
        for (const k of kids) visit(k, inTab, false, null)
        return
      }
      if (mine) owner.node.parts.push(' ')
      for (const k of kids) visit(k, owner, mine, tabs)
      if (mine) owner.node.parts.push(' ')
      return
    }
    const name = CATALOG.get(v.type)
    if (!name) {
      for (const k of kids) visit(k, owner, mine, tabs)
      return
    }
    const props = v.props as Record<string, unknown>
    const parent = owner.node
    const node: Drawn = {
      type: name,
      key: v.key === undefined || v.key === null ? undefined : String(v.key),
      label: typeof props.label === 'string' ? props.label : typeof props.title === 'string' ? props.title : undefined,
      text: '',
      props,
      disabled: props.disabled === true,
      path: `${parent.path}/${v.key === undefined || v.key === null ? `#${parent.children.length}` : String(v.key)}:${name}`,
      element: v.__e instanceof HTMLElement ? v.__e : null,
      children: [],
      parts: []
    }
    parent.children.push(node)
    parent.parts.push(node)
    let tabsHere: Map<string, Drawn> | null = tabs
    if (name === 'Tabs') {
      tabsHere = new Map()
      for (const t of flatten(props.children)) {
        const tv = t as VNode<Record<string, unknown>>
        if (tv.type !== components.Tab) continue
        const tp = tv.props
        const tab: Drawn = {
          type: 'Tab',
          key: tv.key === undefined || tv.key === null ? undefined : String(tv.key),
          label: String(tp.label),
          text: '',
          props: tp,
          disabled: tp.disabled === true,
          path: `${node.path}/${String(tp.value)}:Tab`,
          element: null,
          children: [],
          parts: []
        }
        node.children.push(tab)
        node.parts.push(tab)
        tabsHere.set(String(tp.value), tab)
      }
    }
    const inside: Owner = { node, given: given(props.children) }
    for (const k of kids) visit(k, inside, false, tabsHere)
  }
  visit((root as unknown as Rendered).__k as unknown as Rendered, { node: top, given: { strings: [], props: new Set() } }, true, null)
  const finish = (n: Drawn): void => {
    n.children.forEach(finish)
    n.text = textOf(n)
  }
  finish(top)
  return top
}

function all(node: Drawn): Drawn[] {
  return node.children.flatMap((c) => [c, ...all(c)])
}

function fits(n: Drawn, q: TestQuery): boolean {
  return (
    (q.type === undefined || n.type === q.type) &&
    (q.testId === undefined || n.key === q.testId) &&
    (q.label === undefined || matches(n.label, q.label)) &&
    (q.text === undefined || matches(n.text, q.text))
  )
}

/** The element under `el` matching `selector` whose `attr` is `value` (happy-dom can't parse
 *  every escaped attribute selector, and keys are JSON). */
function withData(el: Element, selector: string, attr: string, value: string): HTMLElement | null {
  return [...el.querySelectorAll<HTMLElement>(selector)].find((e) => e.getAttribute(attr) === value) ?? null
}

const describeQuery = (q: TestQuery): string =>
  JSON.stringify(q, (_k, v: unknown) => (v instanceof RegExp ? String(v) : v))

// ---- The panel ----

export type MountOptions = {
  host?: MockHost
  theme?: 'light' | 'dark'
  /** The page's context id: anything but `mongo-studio` starts it as the "studio" editor tab. */
  panelId?: string
  /** Values an earlier page persisted, by atom key, as if saved at the atom's version. */
  persisted?: { plugin?: Record<string, unknown>; workspace?: Record<string, unknown> }
}

/** The menu open over the page. */
export type OpenMenu = { label: string; items: { label: string; disabled: boolean; danger: boolean }[] }
/** Where a right click lands: a Tree item, a Table row, cell or column header, or a tab. */
export type MenuAt = { item: string } | { row: string; column?: string } | { column: string } | { tab: string }

export type TestPanel = {
  readonly host: MockHost
  /** What the page logged as failing: a view that threw, a menu item that failed. */
  readonly errors: readonly { kind: 'plugin'; message: string }[]
  /** What the page warned about. */
  readonly warnings: readonly string[]
  /** Host calls Orca would refuse. */
  readonly refusals: readonly MockHostRefusal[]
  /** What persisted atoms hold now, by scope and key; `storage` is the rest of the storage. */
  readonly persisted: { plugin: Record<string, unknown>; workspace: Record<string, unknown>; storage: Record<string, unknown> }
  /** The innermost match, or null. */
  find(query: TestQuery): TestElement | null
  findAll(query: TestQuery): TestElement[]
  /** A click on a Button, IconButton, Link or ListItem. */
  press(target: Target): Promise<void>
  /** Types into an Input, Textarea or CodeInput after what it holds (`replace` clears it
   *  first); `submit` then presses Enter (Cmd/Ctrl+Enter where Enter adds a line). */
  type(target: Target, text: string, options?: { replace?: boolean; submit?: boolean }): Promise<void>
  submit(target: Target): Promise<void>
  /** A Switch, Checkbox or Collapsible. */
  toggle(target: Target): Promise<void>
  /** A Select or RadioGroup option, or a Tabs tab, by value. */
  select(target: Target, value: string): Promise<void>
  slide(target: Target, value: number): Promise<void>
  /** Table: a header click. */
  sort(target: Target, column: string): Promise<void>
  /** Table: makes exactly these rows the selection (a click, then Ctrl+clicks). */
  selectRows(target: Target, keys: readonly string[]): Promise<void>
  /** Table: a double click on a row. */
  activateRow(target: Target, key: string): Promise<void>
  loadMore(target: Target): Promise<void>
  /** Tree: a click on an item's chevron. */
  expand(target: Target, key: string): Promise<void>
  collapse(target: Target, key: string): Promise<void>
  /** Tree: a click on an item. */
  selectItem(target: Target, key: string): Promise<void>
  /** Tree: a double click on an item. */
  activateItem(target: Target, key: string): Promise<void>
  expandedOf(target: Target): string[]
  /** Table: the columns shown at `width` px (wide when omitted). */
  columnsOf(target: Target, view?: { width?: number }): string[]
  /** Table: row keys in the order drawn. */
  rowsOf(target: Target): string[]
  /** What a control shows: text, a flag, a number, a tab, or selected keys. */
  valueOf(target: Target): unknown
  /** Right-clicks in a Tree, Table or Tabs and answers the menu that opened, or null. */
  openMenu(target: Target, at: MenuAt): Promise<OpenMenu | null>
  /** The menu open now, or null. */
  menu(): OpenMenu | null
  /** Clicks an item of the open menu. */
  chooseMenuItem(label: string | RegExp): Promise<void>
  /** A CodeInput's or CodeView's CodeMirror view. */
  editorOf(target: Target): EditorView
  /** A click on any element of the page, then the page settles. */
  click(element: Element, init?: MouseEventInit): Promise<void>
  /** A key pressed in an element, then the page settles. */
  key(element: Element, key: string, init?: KeyboardEventInit): Promise<void>
  /** A frame event: `theme`, `workspace.changed`. */
  emit(event: string, payload: unknown): Promise<void>
  /** What the plugin's worker posts; `plugin.on` handlers hear it. */
  post(event: string, payload?: unknown): Promise<void>
  rerender(): Promise<void>
  settled(): Promise<void>
  /** Ends the page, as when the panel closes. */
  unmount(): Promise<void>
}

let current: { page: Page; root: HTMLElement; done: boolean } | null = null
const logs: { errors: { kind: 'plugin'; message: string }[]; warnings: string[] } = { errors: [], warnings: [] }
const consoleError = console.error.bind(console)
const consoleWarn = console.warn.bind(console)
const text = (args: unknown[]): string => args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ')
console.error = (...args: unknown[]) => {
  logs.errors.push({ kind: 'plugin', message: text(args) })
  if (process.env.MONGO_STUDIO_TEST_LOG) consoleError(...args)
}
console.warn = (...args: unknown[]) => {
  logs.warnings.push(text(args))
  if (process.env.MONGO_STUDIO_TEST_LOG) consoleWarn(...args)
}

function endCurrent(): void {
  if (!current || current.done) return
  current.done = true
  current.page.dispose()
  current.root.remove()
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Starts the panel's page with `host` (a new mock host by default) as `window.orca`, and resolves
 * once it has drawn and settled. Mounting again ends the page before: every atom starts over.
 */
export async function mount(panel: PanelModule, opts: MountOptions = {}): Promise<TestPanel> {
  endCurrent()
  const host = opts.host ?? mockHost()
  const ctl = control.get(host)!
  ;(globalThis as { orca?: OrcaFrameApi }).orca = host.frame
  logs.errors = []
  logs.warnings = []
  document.documentElement.classList.toggle('dark', opts.theme === 'dark')
  // Under the workspace the page will read them for: the host's answer, which a test may change.
  const workspace = opts.persisted ? await focusedWorkspace() : WORKSPACE
  for (const [scope, values] of [['plugin', opts.persisted?.plugin], ['workspace', opts.persisted?.workspace]] as const) {
    for (const [key, value] of Object.entries(values ?? {})) {
      const box = keyedAtoms().find((b) => b.key === key && b.options?.persist === scope)
      if (!box) throw new Error(`mount: no atom "${key}" persisted per ${scope}`)
      await host.frame.storage.set(storageKey(box, workspace), { v: box.options?.version ?? 0, value: value as JsonValue })
    }
  }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const studio = opts.panelId !== undefined && opts.panelId !== 'mongo-studio'
  const page = await startPage(panel, root, { surface: studio ? 'studio' : 'panel', studioId: opts.panelId ?? 'studio' })
  const me = { page, root, done: false }
  current = me
  const errors = logs.errors
  const warnings = logs.warnings

  const settled = async (): Promise<void> => {
    let quiet = 0
    for (let i = 0; i < 500 && quiet < 3; i++) {
      await tick()
      quiet = ctl.pending() === 0 && !renderPending() ? quiet + 1 : 0
    }
  }
  /** Runs what a person does, with a gesture granted until the page settles. */
  const act = async (fn: () => unknown): Promise<void> => {
    ctl.grant()
    try {
      await fn()
      await settled()
    } finally {
      ctl.revoke()
    }
  }
  const tree = (): Drawn => snapshot(root)
  const findIn = (q: TestQuery): Drawn | null => {
    const hits = all(tree()).filter((n) => fits(n, q))
    return hits.find((h) => !all(h).some((d) => fits(d, q))) ?? null
  }
  const resolve = (target: Target, action: string, types?: readonly string[]): Drawn => {
    if ('path' in target) {
      const same = all(tree()).find((e) => e.path === target.path)
      if (!same) throw new Error(`${action}: the ${target.type} is no longer in the page`)
      if (types && !types.includes(same.type)) throw new Error(`${action}: expected a ${types.join(' or ')}, not a ${same.type}`)
      return same
    }
    const q: TestQuery = target
    const n = findIn(q)
    if (!n) throw new Error(`${action}: nothing matches ${describeQuery(q)}`)
    if (types && !types.includes(n.type)) throw new Error(`${action}: expected a ${types.join(' or ')}, not a ${n.type} (${describeQuery(q)})`)
    return n
  }
  const dom = (n: Drawn, action: string): HTMLElement => {
    if (!n.element) throw new Error(`${action}: the ${n.type} is not in the page`)
    return n.element
  }
  const clickOn = (el: Element, init: MouseEventInit = {}): void => {
    el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: init.button ?? 0 }))
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }))
  }
  const editor = (n: Drawn, action: string): EditorView => {
    const holder = dom(n, action).querySelector('.ms-codeinput, .ms-cm')
    const v = holder ? EditorView.findFromDOM(holder.querySelector('.cm-editor') as HTMLElement) : null
    if (!v) throw new Error(`${action}: the ${n.type} has no editor yet`)
    return v
  }
  const field = (n: Drawn, action: string): HTMLInputElement | HTMLTextAreaElement => {
    const el = dom(n, action).querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
    if (!el) throw new Error(`${action}: the ${n.type} has no field`)
    return el
  }
  const rowOf = (n: Drawn, key: string, action: string): HTMLElement => {
    const el = withData(dom(n, action), '.ms-grid-row', 'data-key', key)
    if (!el) throw new Error(`${action}: the Table's row "${key}" is not drawn`)
    return el
  }
  const itemOf = (n: Drawn, key: string, action: string): HTMLElement => {
    const el = withData(dom(n, action), '.ms-treeitem', 'data-key', key)
    if (!el) throw new Error(`${action}: the Tree item "${key}" is not shown`)
    return el
  }
  const treeItem = (n: Drawn, key: string): TreeItem | undefined => {
    const walk = (items: readonly TreeItem[]): TreeItem | undefined => {
      for (const i of items) {
        if (i.key === key) return i
        const found = i.children ? walk(i.children) : undefined
        if (found) return found
      }
      return undefined
    }
    return walk((n.props.items as TreeItem[]) ?? [])
  }
  const setExpanded = async (target: Target, key: string, open: boolean, action: string): Promise<void> => {
    const n = resolve(target, action, ['Tree'])
    const item = treeItem(n, key)
    if (!item) throw new Error(`${action}: the Tree has no item "${key}"`)
    if (!item.hasChildren && !item.children?.length) throw new Error(`${action}: the Tree item "${key}" has no children`)
    const el = itemOf(n, key, action)
    if ((el.getAttribute('aria-expanded') === 'true') === open) return
    await act(() => clickOn(el.querySelector('.ms-tree-twisty')!))
  }
  const readMenu = (): OpenMenu | null => {
    const el = document.querySelector<HTMLElement>('.ms-menu')
    if (!el) return null
    return {
      label: el.getAttribute('aria-label') ?? '',
      items: [...el.querySelectorAll<HTMLElement>('.ms-menu-item, .ms-menu-sep')].map((i) =>
        i.classList.contains('ms-menu-sep') ? { label: '—', disabled: true, danger: false } : { label: fold(i.textContent ?? ''), disabled: i.getAttribute('aria-disabled') === 'true', danger: i.hasAttribute('data-danger') }
      )
    }
  }
  const storageNow = (): Record<string, JsonValue> => host.data().storage

  const view: TestPanel = {
    host,
    errors,
    warnings,
    get refusals() {
      return host.refusals
    },
    get persisted() {
      const out = { plugin: {} as Record<string, unknown>, workspace: {} as Record<string, unknown>, storage: {} as Record<string, unknown> }
      const prefix = `html-panel.workspace:${page.workspace}:`
      for (const [key, value] of Object.entries(storageNow())) {
        const v = value as { value?: unknown }
        if (key.startsWith('html-panel.plugin:')) out.plugin[key.slice('html-panel.plugin:'.length)] = v.value
        else if (key.startsWith(prefix)) out.workspace[key.slice(prefix.length)] = v.value
        else if (!key.startsWith('html-panel.')) out.storage[key] = value
      }
      return out
    },
    find: (q) => findIn(q),
    findAll: (q) => all(tree()).filter((n) => fits(n, q)),
    async press(target) {
      const n = resolve(target, 'press', ['Button', 'IconButton', 'Link', 'ListItem'])
      if (n.disabled) throw new Error(`press: the ${n.type} "${n.label ?? n.text}" is disabled`)
      const el = dom(n, 'press')
      await act(() => clickOn(el.tagName === 'BUTTON' ? el : el.querySelector('button') ?? el))
    },
    async type(target, typed, o = {}) {
      const n = resolve(target, 'type', ['Input', 'Textarea', 'CodeInput'])
      if (n.disabled) throw new Error(`type: the ${n.type} "${n.label}" is disabled`)
      await act(() => {
        if (n.type === 'CodeInput') {
          const v = editor(n, 'type')
          const from = o.replace ? 0 : v.state.doc.length
          v.dispatch({ changes: { from, to: v.state.doc.length, insert: typed }, selection: { anchor: from + typed.length }, userEvent: 'input.paste' })
          return
        }
        const el = field(n, 'type')
        el.value = (o.replace ? '' : el.value) + typed
        el.dispatchEvent(new InputEvent('input', { bubbles: true }))
      })
      if (o.submit) await view.submit(n)
    },
    async submit(target) {
      const n = resolve(target, 'submit', ['Input', 'Textarea', 'CodeInput'])
      if (typeof n.props.onSubmit !== 'function') throw new Error(`submit: the ${n.type} "${n.label}" has no onSubmit`)
      await act(() => {
        if (n.type === 'CodeInput') {
          const v = editor(n, 'submit')
          const rows = typeof n.props.rows === 'number' ? n.props.rows : 1
          v.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: rows > 1, bubbles: true, cancelable: true }))
          return
        }
        field(n, 'submit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: n.type === 'Textarea', bubbles: true, cancelable: true }))
      })
    },
    async toggle(target) {
      const n = resolve(target, 'toggle', ['Switch', 'Checkbox', 'Collapsible'])
      if (n.disabled) throw new Error(`toggle: the ${n.type} "${n.label}" is disabled`)
      const el = dom(n, 'toggle')
      const control =
        n.type === 'Switch' ? el.querySelector('[role=switch]') : n.type === 'Checkbox' ? el.querySelector('input[type=checkbox]') : el.querySelector('.ms-coll-trigger')
      await act(() => clickOn(control!))
    },
    async select(target, value) {
      const n = resolve(target, 'select', ['Select', 'RadioGroup', 'Tabs'])
      const el = dom(n, 'select')
      if (n.type === 'Tabs') {
        const tab = withData(el, '.ms-tab', 'data-key', value) as HTMLButtonElement | null
        if (!tab || tab.disabled) throw new Error(`select: the Tabs have no enabled tab "${value}"`)
        await act(() => clickOn(tab))
        return
      }
      const option = (n.props.options as { value: string; disabled?: boolean }[]).find((o) => o.value === value)
      if (!option || option.disabled || n.disabled) throw new Error(`select: the ${n.type} "${n.label}" has no enabled option "${value}"`)
      await act(() => {
        if (n.type === 'Select') {
          const select = el.querySelector('select')!
          select.value = value
          select.dispatchEvent(new Event('change', { bubbles: true }))
        } else {
          const index = (n.props.options as { value: string }[]).indexOf(option)
          clickOn(el.querySelectorAll('input[type=radio]')[index]!)
        }
      })
    },
    async slide(target, value) {
      const n = resolve(target, 'slide', ['Slider'])
      await act(() => {
        const input = dom(n, 'slide').querySelector('input[type=range]') as HTMLInputElement
        input.value = String(value)
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
      })
    },
    async sort(target, column) {
      const n = resolve(target, 'sort', ['Table'])
      const th = withData(dom(n, 'sort'), '.ms-grid-th', 'data-col', column)?.querySelector('button')
      if (!th) throw new Error(`sort: the Table's column "${column}" can't be sorted`)
      await act(() => clickOn(th))
    },
    async selectRows(target, keys) {
      const n = resolve(target, 'selectRows', ['Table', 'Steps'])
      if (n.type === 'Steps') {
        // A step is selected by pressing its card, one at a time.
        if (keys.length !== 1) throw new Error('selectRows: a Steps selects one step')
        const button = withData(dom(n, 'selectRows'), '.ms-step-select', 'data-key', keys[0]!)
        if (!button) throw new Error(`selectRows: the Steps has no step "${keys[0]}"`)
        await act(() => clickOn(button))
        return
      }
      const mode = (n.props.selectionMode as string | undefined) ?? 'none'
      if (mode === 'none' || (mode === 'single' && keys.length > 1)) throw new Error(`selectRows: the Table's selectionMode is ${mode}`)
      const rows = n.props.rows as TableRow[]
      for (const k of keys) if (!rows.some((r) => r.key === k)) throw new Error(`selectRows: the Table has no row "${k}"`)
      const el = dom(n, 'selectRows')
      const drawn = keys.every((k) => withData(el, '.ms-grid-row', 'data-key', k))
      if (!keys.length || !drawn) {
        // Nothing to click (an empty selection), or rows scrolled out of what is drawn.
        await act(() => (n.props.onSelectionChange as ((s: { keys: string[] }) => void) | undefined)?.({ keys: [...keys] }))
        return
      }
      // A click, then a Ctrl+click on each other row, each after the page has drawn the last.
      for (const [i, k] of keys.entries()) {
        const table = i === 0 ? n : resolve(target, 'selectRows', ['Table'])
        await act(() => clickOn(rowOf(table, k, 'selectRows'), { ctrlKey: i > 0 }))
      }
    },
    async activateRow(target, key) {
      const n = resolve(target, 'activateRow', ['Table'])
      if (typeof n.props.onRowAction !== 'function') throw new Error('activateRow: the Table has no onRowAction')
      const row = rowOf(n, key, 'activateRow')
      await act(() => row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    },
    async loadMore(target) {
      const n = resolve(target, 'loadMore', ['Table'])
      if (n.props.hasMore !== true || typeof n.props.onLoadMore !== 'function') throw new Error('loadMore: the Table has no more rows')
      await act(() => (n.props.onLoadMore as () => void)())
    },
    expand: (target, key) => setExpanded(target, key, true, 'expand'),
    collapse: (target, key) => setExpanded(target, key, false, 'collapse'),
    async selectItem(target, key) {
      const n = resolve(target, 'selectItem', ['Tree'])
      if (treeItem(n, key)?.disabled) throw new Error(`selectItem: the Tree item "${key}" is disabled`)
      const el = itemOf(n, key, 'selectItem')
      await act(() => clickOn(el))
    },
    async activateItem(target, key) {
      const n = resolve(target, 'activateItem', ['Tree'])
      if (treeItem(n, key)?.disabled || typeof n.props.onAction !== 'function') throw new Error(`activateItem: the Tree item "${key}" cannot be activated`)
      const el = itemOf(n, key, 'activateItem')
      await act(() => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    },
    expandedOf(target) {
      const n = resolve(target, 'expandedOf', ['Tree'])
      return [...dom(n, 'expandedOf').querySelectorAll('.ms-treeitem[aria-expanded=true]')].map((e) => e.getAttribute('data-key')!)
    },
    columnsOf(target, at = {}) {
      const n = resolve(target, 'columnsOf', ['Table'])
      const width = at.width ?? Number.POSITIVE_INFINITY
      return (n.props.columns as TableColumn[]).filter((c) => !(c.hideBelow === 'sm' && width < 360) && !(c.hideBelow === 'md' && width < 480)).map((c) => c.key)
    },
    rowsOf(target) {
      const n = resolve(target, 'rowsOf', ['Table', 'Steps'])
      if (n.type === 'Steps') return (n.props.items as { key: string }[]).map((s) => s.key)
      return (n.props.rows as TableRow[]).map((r) => r.key)
    },
    valueOf(target) {
      const n = resolve(target, 'valueOf')
      const el = dom(n, 'valueOf')
      switch (n.type) {
        case 'Input':
        case 'Textarea':
          return field(n, 'valueOf').value
        case 'CodeInput':
          return editor(n, 'valueOf').state.doc.toString()
        case 'Select':
          return el.querySelector('select')!.value
        case 'Switch':
          return el.querySelector('[role=switch]')!.getAttribute('aria-checked') === 'true'
        case 'Checkbox':
          return (el.querySelector('input[type=checkbox]') as HTMLInputElement).checked
        case 'RadioGroup': {
          const radios = [...el.querySelectorAll<HTMLInputElement>('input[type=radio]')]
          const i = radios.findIndex((r) => r.checked)
          return i < 0 ? '' : (n.props.options as { value: string }[])[i]!.value
        }
        case 'Slider':
          return Number((el.querySelector('input[type=range]') as HTMLInputElement).value)
        case 'Collapsible':
          return el.querySelector('.ms-coll-trigger')!.getAttribute('aria-expanded') === 'true'
        case 'Tabs':
          return el.querySelector('.ms-tab[aria-selected=true]')?.getAttribute('data-key') ?? ''
        case 'Tree':
          return el.querySelector('.ms-treeitem[aria-selected=true]')?.getAttribute('data-key') ?? ''
        case 'Table':
          return (n.props.selected as string[] | undefined) ?? [...el.querySelectorAll('.ms-grid-row[aria-selected=true]')].map((r) => r.getAttribute('data-key')!)
        default:
          throw new Error(`valueOf: a ${n.type} holds no value`)
      }
    },
    async openMenu(target, at) {
      const n = resolve(target, 'openMenu', ['Tree', 'Table', 'Tabs'])
      const el = dom(n, 'openMenu')
      let spot: Element | null
      if ('item' in at) spot = itemOf(n, at.item, 'openMenu')
      else if ('tab' in at) spot = withData(el, '.ms-tab', 'data-key', at.tab)
      else if ('row' in at) {
        const row = rowOf(n, at.row, 'openMenu')
        spot = at.column === undefined ? row : withData(row, '[data-col]', 'data-col', at.column)
      } else spot = withData(el, '.ms-grid-th', 'data-col', at.column)
      if (!spot) throw new Error(`openMenu: nothing to right-click at ${JSON.stringify(at)}`)
      await act(() => {
        spot.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }))
        spot.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }))
      })
      return readMenu()
    },
    menu: readMenu,
    async chooseMenuItem(label) {
      const items = [...document.querySelectorAll<HTMLElement>('.ms-menu .ms-menu-item')]
      const item = items.find((i) => matches(fold(i.textContent ?? ''), label))
      if (!item) throw new Error(`chooseMenuItem: "${String(label)}" is not in ${JSON.stringify(readMenu()?.items.map((i) => i.label) ?? 'no menu')}`)
      if (item.getAttribute('aria-disabled') === 'true') throw new Error(`chooseMenuItem: "${String(label)}" is greyed out`)
      await act(() => clickOn(item))
    },
    editorOf: (target) => editor(resolve(target, 'editorOf', ['CodeInput', 'CodeView']), 'editorOf'),
    click: (element, init) => act(() => clickOn(element, init)),
    key: (element, key, init) => act(() => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))),
    async emit(event, payload) {
      ctl.emitFrame(event, payload)
      await settled()
    },
    async post(event, payload) {
      ctl.post(event, payload ?? null)
      await settled()
    },
    async rerender() {
      changed()
      await settled()
    },
    settled,
    async unmount() {
      if (current === me) endCurrent()
      else if (!me.done) {
        me.done = true
        me.page.dispose()
        me.root.remove()
      }
      await settled()
    }
  }
  await settled()
  return view
}

/** Ends the page a test left mounted, so its timers stop with the file. */
export function unmountAll(): void {
  endCurrent()
}
