// Starts the panel in its page: loads the persisted atoms, runs the panel's `setup` and draws it,
// again after every change (store.ts). Both of Mongo Studio's pages run it (src/main.tsx): the
// sidebar panel (dist/panel.html) and the full-size "studio" editor tab (dist/studio.html). The
// tests start the same page in happy-dom (testing.tsx).
import { render } from 'preact'
import { ErrorBoundary } from './components'
import { MenuHost } from './menu'
import { colorScheme, hostCall, onFrame, plugin, storage } from './services'
import { atom, changed, keyedAtoms, load, onPersist, resetAtoms, set, setRenderer, toJson, type Box, type ReadonlyAtom } from './store'
import { PANEL_CSS } from './style'
import type { Disposable, UiNode } from './types'

/** Passed to the panel's `setup`. */
export type PanelContext = {
  /** Disposed when the page goes away. */
  subscriptions: Disposable[]
  /** Aborts when the page goes away. */
  signal: AbortSignal
  /** Whether the page is shown. */
  visible: ReadonlyAtom<boolean>
  /** `mongo-studio` in the sidebar, STUDIO_TAB (src/panel/state.ts) in the editor tab. */
  panel: { id: string }
}
/** src/panel.tsx: what it draws, and what it starts once before the first draw. */
export type PanelModule = {
  default: () => UiNode
  setup?: (ctx: PanelContext) => void | (() => void)
}
export type PageOptions = {
  /** `panel` (the sidebar) or `studio` (the editor tab). */
  surface: 'panel' | 'studio'
  /** The context id the page gives `setup` in the editor tab. */
  studioId: string
}
export type Page = {
  /** The workspace whose `workspace` atoms the page loaded. */
  workspace: string
  /** Ends the page: what `setup` started, its subscriptions, and the drawing. */
  dispose(): void
}

/** Where `plugin` and `workspace` atoms were kept before they moved to the plugin's storage. */
const LOCAL_PREFIX = 'mongo-studio.html-panel:'

type Stored = { v: number; value: unknown }

/**
 * Where a keyed atom is kept, in the plugin's own storage (`storage:own`), which outlives the
 * page and Orca restarts: `plugin` atoms under their own prefix, `workspace` ones per focused
 * workspace, and `storage` atoms under their key as it is, shared with the worker.
 */
export function storageKey(box: Box, workspace: string): string {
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

type Legacy = { plugin: Record<string, unknown>; workspace: Record<string, unknown> }

/**
 * Reads an atom. A `plugin` or `workspace` one this page has never kept is brought over once from
 * where it was: what Mongo Studio 1.3's components panel kept (`legacy`, read by the worker from
 * Orca's panel-state.json), or else the page's own local storage, where the first HTML panel
 * kept it. Its first save then keeps it here.
 */
async function readStored(box: Box, workspace: string, legacy: () => Promise<Legacy>): Promise<void> {
  try {
    const stored = await storage.get(storageKey(box, workspace))
    if (box.options?.persist === 'storage') {
      if (stored !== null) load(box, stored)
      return
    }
    let value = stored === null ? undefined : unwrap(box, stored)
    if (stored === null) {
      const old = (await legacy())[box.options?.persist === 'workspace' ? 'workspace' : 'plugin'][box.key!] as { version?: unknown; value?: unknown } | undefined
      if (old && typeof old.version === 'number') value = unwrap(box, { v: old.version, value: old.value })
    }
    if (stored === null && value === undefined) {
      try {
        const raw = localStorage.getItem(LOCAL_PREFIX + box.key)
        if (raw !== null) value = unwrap(box, JSON.parse(raw))
      } catch {
        // Nothing to bring over.
      }
    }
    if (value !== undefined) {
      load(box, value)
      if (stored === null) void storage.set(storageKey(box, workspace), { v: box.options?.version ?? 0, value: toJson(value) ?? null }).catch(() => {})
    }
  } catch {
    // The store is unreachable: the atom keeps its initial value.
  }
}

/** The focused workspace, which `workspace` atoms are kept for. */
export async function focusedWorkspace(): Promise<string> {
  try {
    const context = (await hostCall('workspace.readContext')) as { workspaceId?: string } | null
    return context?.workspaceId ?? 'none'
  } catch {
    return 'none'
  }
}

/** Persisted atoms load before the first render. Answers the workspace its `workspace` atoms
 *  were read for, and what stops listening to storage. */
async function loadPersisted(): Promise<{ workspace: string; listening: Disposable }> {
  const boxes = keyedAtoms().filter((b) => b.options?.persist && b.options.persist !== 'memory')
  const workspace = await focusedWorkspace()
  let legacy: Promise<Legacy> | undefined
  const askLegacy = (): Promise<Legacy> =>
    (legacy ??= (plugin.request('panel.legacyState', { workspace }) as Promise<Legacy>).catch(() => ({ plugin: {}, workspace: {} })))
  await Promise.all(boxes.map((b) => readStored(b, workspace, askLegacy)))
  onPersist((box) => {
    const scope = box.options?.persist
    if (!scope || scope === 'memory') return
    const value = toJson(box.value)
    if (value === undefined) return
    const stored = scope === 'storage' ? value : { v: box.options?.version ?? 0, value }
    void storage.set(storageKey(box, workspace), stored).catch(() => {})
  })
  // `storage` atoms stay current when the worker, another page or the editor tab changes their
  // key. `plugin` and `workspace` ones are each page's own snapshot (the layout of the tabs it
  // shows): reloading another page's would make the two pages save their own back and forth.
  const none = (): Promise<Legacy> => Promise.resolve({ plugin: {}, workspace: {} })
  const listening = storage.onDidChange(({ key }) => {
    const box = boxes.find((b) => b.options?.persist === 'storage' && b.key === key)
    if (box) void readStored(box, workspace, none)
  })
  return { workspace, listening }
}

function Root({ panel }: { panel: PanelModule }) {
  return (
    <>
      <div class="ms-panel ms-scroll">{panel.default()}</div>
      <MenuHost />
    </>
  )
}

/** The page's style, once per document. */
function addStyle(): void {
  if (document.getElementById('ms-style')) return
  const style = document.createElement('style')
  style.id = 'ms-style'
  style.textContent = PANEL_CSS
  document.head.appendChild(style)
}

/**
 * Starts `panel` in `root`. Every atom starts from its initial value, then the persisted ones
 * load, and the panel draws once they have.
 */
export async function startPage(panel: PanelModule, root: HTMLElement, options: PageOptions): Promise<Page> {
  addStyle()
  resetAtoms()
  const inStudio = options.surface === 'studio'
  // In the "studio" editor tab the page is a custom editor: Orca waits for it to ask for its
  // document. The tab only uses the file to exist, so the content is read and left alone.
  if (inStudio) void globalThis.orca.document?.get().catch(() => {})
  const { workspace, listening } = await loadPersisted()
  const subscriptions: Disposable[] = [listening]
  // The sidebar panel follows the focused workspace, whose layout it shows: when another is
  // focused, the page starts again with that one's (a moment later, so this one's last save
  // lands). The editor tab stays with the workspace it opened in.
  if (!inStudio) {
    subscriptions.push(
      onFrame('workspace.changed', ({ context }: { context?: { workspaceId?: string } | null }) => {
        if ((context?.workspaceId ?? 'none') !== workspace) setTimeout(() => location.reload(), 400)
      })
    )
  }
  const controller = new AbortController()
  const visible = atom(document.visibilityState !== 'hidden')
  const onVisibility = (): void => set(visible, document.visibilityState !== 'hidden')
  document.addEventListener('visibilitychange', onVisibility)
  const ctx: PanelContext = { subscriptions: [], signal: controller.signal, visible, panel: { id: inStudio ? options.studioId : 'mongo-studio' } }
  const cleanup = panel.setup?.(ctx)
  // The theme lives in <html>'s class; a switch re-renders what reads it.
  let lastScheme = colorScheme()
  subscriptions.push(
    onFrame('theme', () => {
      if (colorScheme() !== lastScheme) {
        lastScheme = colorScheme()
        changed()
      }
    })
  )
  const draw = (): void => render(<ErrorBoundary><Root panel={panel} /></ErrorBoundary>, root)
  setRenderer(draw)
  draw()
  let disposed = false
  return {
    workspace,
    dispose() {
      if (disposed) return
      disposed = true
      controller.abort()
      for (const s of [...ctx.subscriptions, ...subscriptions]) s.dispose()
      if (typeof cleanup === 'function') cleanup()
      document.removeEventListener('visibilitychange', onVisibility)
      setRenderer(null)
      render(null, root)
    }
  }
}
