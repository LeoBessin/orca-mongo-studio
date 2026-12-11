/** @jsxImportSource preact */
// Mongo Studio's panel, an HTML panel (`"ui": "html"`) until Orca's components catch up: the views
// in src/panel/ are written for a components panel, and this runtime draws them in the page instead
// of Orca, so the panel can have what Orca's components don't offer yet: code fields with
// highlighting and suggestions (stablyai/orca#47702), folding JSON and a table header that scrolls
// with its cells (stablyai/orca#45304). The sidebar loads dist/panel.html, the full-size "studio"
// editor tab dist/studio.html; both run dist/panel-html.js, bundled by dev/build.mjs.
import { render, type ComponentChildren } from 'preact'
import type { PanelContext } from 'orca'
import * as panel from '../panel'
import { STUDIO_TAB } from '../panel/state'
import { ErrorBoundary } from './components'
import { host, mountedComponent, scheme, storage } from './orca'
import { atom, changed, keyedAtoms, load, onPersist, set, setRenderer, toJson, type Box } from './store'
import { PANEL_CSS } from './style'

/** Where `plugin` and `workspace` atoms were kept before they moved to the plugin's storage. */
const LOCAL_PREFIX = 'mongo-studio.html-panel:'
/** dist/studio.html, the "studio" editor tab, says so in a meta tag; dist/panel.html is the sidebar. */
const inStudioTab = document.querySelector('meta[name="mongo-studio-surface"]')?.getAttribute('content') === 'studio'

type Stored = { v: number; value: unknown }

/**
 * Where a keyed atom is kept. Orca keeps a components panel's `plugin` and `workspace` atoms
 * itself; here they go in the plugin's own storage (`storage:own`), which outlives the page and
 * Orca restarts, under their own prefix: `workspace` ones per focused workspace. `storage` atoms
 * use their key as they are, shared with the worker, as in a components panel.
 */
function storageKey(box: Box, workspace: string): string {
  const scope = box.options?.persist
  if (scope === 'storage') return box.key!
  return scope === 'workspace' ? `html-panel.workspace:${workspace}:${box.key}` : `html-panel.plugin:${box.key}`
}

/** A stored `{ v, value }`, migrated when its version is older; undefined when unusable. */
function unwrap(box: Box, stored: unknown): unknown {
  if (!stored || typeof stored !== 'object' || !('v' in stored)) return undefined
  const { v, value } = stored as Stored
  const version = box.options?.version ?? 0
  if (v === version) return value
  return box.options?.migrate ? box.options.migrate(value as never, v) : undefined
}

async function readStored(box: Box, workspace: string): Promise<void> {
  try {
    const stored = await storage.get(storageKey(box, workspace))
    if (box.options?.persist === 'storage') {
      if (stored !== null) load(box, stored)
      return
    }
    let value = stored === null ? undefined : unwrap(box, stored)
    // Brought over once from the page's own storage, where the preview panel kept it.
    if (stored === null) {
      try {
        const raw = localStorage.getItem(LOCAL_PREFIX + box.key)
        if (raw !== null) value = unwrap(box, JSON.parse(raw))
      } catch {
        // Nothing to bring over.
      }
    }
    if (value !== undefined) load(box, value)
  } catch {
    // The store is unreachable: the atom keeps its initial value.
  }
}

/** The focused workspace, which `workspace` atoms are kept for. */
async function focusedWorkspace(): Promise<string> {
  try {
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    return context?.workspaceId ?? 'none'
  } catch {
    return 'none'
  }
}

/** Persisted atoms load before the first render, as in a components panel. */
async function loadPersisted(): Promise<void> {
  const boxes = keyedAtoms().filter((b) => b.options?.persist && b.options.persist !== 'memory')
  const workspace = boxes.some((b) => b.options?.persist === 'workspace') ? await focusedWorkspace() : 'none'
  await Promise.all(boxes.map((b) => readStored(b, workspace)))
  onPersist((box) => {
    const scope = box.options?.persist
    if (!scope || scope === 'memory') return
    const value = toJson(box.value)
    if (value === undefined) return
    const stored = scope === 'storage' ? value : { v: box.options?.version ?? 0, value }
    void storage.set(storageKey(box, workspace), stored).catch(() => {})
  })
  // Atoms stay current when the worker, another panel or the editor tab changes their key.
  storage.onDidChange(({ key }) => {
    const box = boxes.find((b) => storageKey(b, workspace) === key)
    if (box) void readStored(box, workspace)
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
  const ctx: PanelContext = { subscriptions: [], signal: controller.signal, visible: visible as never, panel: { id: inStudioTab ? STUDIO_TAB : 'mongo-studio' } }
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
