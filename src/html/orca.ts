// The `orca` module of a components panel, for the HTML panel: the build maps `orca` here, so
// the panel's views (src/panel/) run unchanged in a page of their own. State and the render loop
// are in store.ts, the components in components.tsx and code.tsx; the services forward to the
// frame's `window.orca`, which has the same plugin, storage, settings and secrets APIs.
import { createElement, Fragment } from 'preact'
import type { JsonValue, OrcaEvents } from 'orca'
import * as C from './components'
import { CodeInput, CodeView } from './code'

export { atom, derived, read, set, update } from './store'
export { Fragment }

export const {
  Stack, Row, Text, Heading, Button, IconButton, Badge, Card, List, ListItem, Input, Switch, Select, Separator, Progress, Spinner,
  EmptyState, Link, Code, Textarea, Checkbox, RadioGroup, Slider, Field, Tabs, Tab, Collapsible, Toolbar, Grid, Table, Tree, Markdown,
  Image, KeyValue, Callout, Skeleton, RelativeTime, Box
} = C
export { CodeInput, CodeView }

/** Components by name, for `h('CodeInput', …)` and `ui.has()`. */
const REGISTRY: Record<string, unknown> = {
  Stack, Row, Text, Heading, Button, IconButton, Badge, Card, List, ListItem, Input, Switch, Select, Separator, Progress, Spinner,
  EmptyState, Link, Code, Textarea, Checkbox, RadioGroup, Slider, Field, Tabs, Tab, Collapsible, Toolbar, Grid, Table, Tree, Markdown,
  Image, KeyValue, Callout, Skeleton, RelativeTime, Box, CodeView, CodeInput
}

const unsupported = new Map<string, (props: object) => unknown>()
export function resolve(type: unknown): unknown {
  if (typeof type !== 'string') return type
  const known = REGISTRY[type]
  if (known) return known
  let fallback = unsupported.get(type)
  if (!fallback) {
    fallback = () => createElement(C.Unsupported, { name: type })
    unsupported.set(type, fallback)
  }
  return fallback
}

export function h(type: unknown, props: object | null, ...children: unknown[]): unknown {
  return createElement(resolve(type) as never, props as never, ...(children as never[]))
}

let mounted: (() => unknown) | null = null
export function mount(component: () => unknown): void {
  mounted = component
}
export function mountedComponent(): (() => unknown) | null {
  return mounted
}

// ---- Services: the frame's `window.orca` ----

const frame = (): OrcaFrameApi => globalThis.orca

export const host = {
  call: (method: string, params?: unknown, options?: unknown) => (frame().host.call as (...a: unknown[]) => Promise<unknown>)(method, params, options),
  has: (method: string) => frame().host.has(method)
}
export const api = {
  get major() {
    return frame().api.major
  },
  get minor() {
    return frame().api.minor
  }
}

export function scheme(): 'light' | 'dark' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}
export const env = {
  get locale() {
    return frame().locale
  },
  get theme() {
    return { colorScheme: scheme() }
  },
  client: 'desktop' as const
}

const EXTRA_PROPS: Record<string, readonly string[]> = { actions: ['Tabs'], highlightAll: ['CodeView'], menu: ['Tree', 'Table', 'Tabs'] }

/** Catalog 5: Orca's own catalog 4, plus CodeInput. */
export const ui = {
  catalog: 5,
  // This runtime's additions, asked for by name: Tabs `actions` (components.tsx), CodeView
  // `highlightAll` (code.tsx: CodeMirror has no size or line-length limit), and the right-click
  // `menu` of Tree, Table and Tabs (menu.tsx). Any other prop is Orca's.
  has: (component: string, prop?: string) =>
    component in REGISTRY && (prop === undefined || !(prop in EXTRA_PROPS) || EXTRA_PROPS[prop]!.includes(component))
}

export const plugin = {
  request: (...args: unknown[]) => (frame().plugin.request as (...a: unknown[]) => Promise<JsonValue>)(...args),
  on: (event: string, handler: (payload: JsonValue) => void) => (frame().plugin.on as (e: string, h: (p: JsonValue) => void) => { dispose(): void })(event, handler)
}
export const storage = {
  get: (key: string) => frame().storage.get(key),
  set: (key: string, value: JsonValue) => frame().storage.set(key, value),
  delete: (key: string) => frame().storage.delete(key),
  keys: () => frame().storage.keys(),
  onDidChange: (listener: (change: { key: string }) => void) => frame().storage.onDidChange(listener)
}
export const settings = {
  get: (key?: string) => (key === undefined ? frame().settings.get() : frame().settings.get(key)),
  set: (key: string, value: JsonValue) => frame().settings.set(key, value),
  onDidChange: (listener: (change: { key: string }) => void) => frame().settings.onDidChange(listener)
}
export const secrets = {
  get: (key: string) => frame().secrets.get(key),
  set: (key: string, value: string) => frame().secrets.set(key, value),
  delete: (key: string) => frame().secrets.delete(key)
}
export const shell = {
  openExternal: (url: string) => {
    const s = frame().shell
    return s ? s.openExternal(url) : Promise.reject(Object.assign(new Error('openExternal is not available'), { code: 'not_permitted' }))
  }
}
export const files = {
  saveAs: (options: { suggestedName?: string; mimeType?: string; data: string | ArrayBuffer }) => {
    const f = frame().files
    return f ? f.saveAs(options) : Promise.reject(Object.assign(new Error('saveAs is not available'), { code: 'not_permitted' }))
  }
}
export function on<E extends keyof OrcaEvents>(event: E, handler: (payload: OrcaEvents[E]) => void): { dispose(): void } {
  return frame().on(event as never, handler as never)
}

type OrcaFrameApi = typeof globalThis.orca
