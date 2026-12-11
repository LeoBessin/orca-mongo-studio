/** @jsxImportSource preact */
// Mongo Studio's panel as an HTML panel (`"ui": "html"`): the same views as the components panel
// (src/panel.tsx), drawn in the page by this runtime instead of by Orca, so the panel can have what
// Orca's components don't offer yet: code fields with highlighting and suggestions, folding JSON
// and a table header that scrolls with its cells. Bundled to dist/panel-html.js by dev/build.mjs.
import { render, type ComponentChildren } from 'preact'
import type { PanelContext } from 'orca'
import * as panel from '../panel'
import { STUDIO_TAB } from '../panel/state'
import { ErrorBoundary } from './components'
import { mountedComponent, scheme, storage } from './orca'
import { atom, changed, keyedAtoms, load, onPersist, set, setRenderer, toJson, type Box } from './store'
import { PANEL_CSS } from './style'

const LOCAL_PREFIX = 'mongo-studio.html-panel:'
/** dist/studio.html, the "studio" editor tab, says so in a meta tag; dist/panel.html is the sidebar. */
const inStudioTab = document.querySelector('meta[name="mongo-studio-surface"]')?.getAttribute('content') === 'studio'

type Stored = { v: number; value: unknown }

function readLocal(box: Box): void {
  try {
    const raw = localStorage.getItem(LOCAL_PREFIX + box.key)
    if (raw === null) return
    const stored = JSON.parse(raw) as Stored
    const version = box.options?.version ?? 0
    if (stored.v === version) load(box, stored.value)
    else if (box.options?.migrate) load(box, box.options.migrate(stored.value as never, stored.v))
  } catch {
    // Unreadable or blocked storage: the atom keeps its initial value.
  }
}

async function readStorage(box: Box): Promise<void> {
  try {
    const value = await storage.get(box.key!)
    if (value !== null) load(box, value)
  } catch {
    // The worker's store is unreachable: the atom keeps its initial value.
  }
}

/** Persisted atoms load before the first render, as in a components panel. */
async function loadPersisted(): Promise<void> {
  const boxes = keyedAtoms().filter((b) => b.options?.persist && b.options.persist !== 'memory')
  await Promise.all(boxes.map((b) => (b.options!.persist === 'storage' ? readStorage(b) : (readLocal(b), Promise.resolve()))))
  onPersist((box) => {
    const scope = box.options?.persist
    if (!scope || scope === 'memory') return
    const value = toJson(box.value)
    if (value === undefined) return
    if (scope === 'storage') void storage.set(box.key!, value).catch(() => {})
    else {
      try {
        localStorage.setItem(LOCAL_PREFIX + box.key, JSON.stringify({ v: box.options?.version ?? 0, value }))
      } catch {
        // Not kept past this page.
      }
    }
  })
  // `storage` atoms stay current when the worker or another panel changes their key.
  storage.onDidChange(({ key }) => {
    const box = boxes.find((b) => b.key === key && b.options?.persist === 'storage')
    if (box) void readStorage(box)
  })
}

function Root() {
  const component = mountedComponent() ?? panel.default
  return <div class="ms-panel ms-scroll">{(component as () => ComponentChildren)()}</div>
}

async function start(): Promise<void> {
  const style = document.createElement('style')
  style.textContent = PANEL_CSS
  document.head.appendChild(style)
  const root = document.getElementById('root')!

  // In the "studio" editor tab the page is a custom editor: Orca waits for it to ask for its
  // document. The tab only uses the file to exist, so the content is read and left alone.
  if (inStudioTab) void globalThis.orca.document?.get().catch(() => {})
  await loadPersisted()
  const controller = new AbortController()
  const visible = atom(document.visibilityState !== 'hidden')
  document.addEventListener('visibilitychange', () => set(visible, document.visibilityState !== 'hidden'))
  const ctx: PanelContext = { subscriptions: [], signal: controller.signal, visible: visible as never, panel: { id: inStudioTab ? STUDIO_TAB : 'mongo-studio-html' } }
  const cleanup: unknown = panel.setup?.(ctx as never)
  // The theme lives in <html>'s class; a switch re-renders what reads `env.theme`.
  let lastScheme = scheme()
  globalThis.orca.on('theme', () => {
    if (scheme() !== lastScheme) {
      lastScheme = scheme()
      changed()
    }
  })
  addEventListener('pagehide', () => {
    controller.abort()
    for (const s of ctx.subscriptions) s.dispose()
    if (typeof cleanup === 'function') (cleanup as () => void)()
  })
  const draw = (): void => render(<ErrorBoundary><Root /></ErrorBoundary>, root)
  setRenderer(draw)
  draw()
}

void start().catch((error: unknown) => {
  document.body.textContent = `Mongo Studio could not start: ${error instanceof Error ? error.message : String(error)}`
})
