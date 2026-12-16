/** @jsxImportSource preact */
// Mongo Studio's panel, an HTML panel (`"ui": "html"`) until Orca's components catch up: the views
// in src/panel/ are written for a components panel, and this runtime draws them in the page instead
// of Orca, so the panel can have what Orca's components don't offer yet: code fields with
// highlighting and suggestions (stablyai/orca#47702), folding JSON, a table header that scrolls
// with its cells (stablyai/orca#45304) and right-click menus (menu.tsx). The sidebar loads dist/panel.html, the full-size "studio"
// editor tab dist/studio.html; both run dist/panel-html.js, bundled by dev/build.mjs.
import { render, type ComponentChildren } from 'preact'
import type { PanelContext } from 'orca'
import * as panel from '../panel'
import { STUDIO_TAB } from '../panel/state'
import { ErrorBoundary } from './components'
import { MenuHost } from './menu'
import { host, mountedComponent, plugin, scheme, storage } from './orca'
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

type Legacy = { plugin: Record<string, unknown>; workspace: Record<string, unknown> }

/**
 * Reads an atom. A `plugin` or `workspace` one this page has never kept is brought over once from
 * where it was: what the components panel kept (`legacy`, read by the worker from Orca's
 * panel-state.json), or else the page's own storage, where the HTML preview panel kept it. Its
 * first save then keeps it here.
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
async function focusedWorkspace(): Promise<string> {
  try {
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    return context?.workspaceId ?? 'none'
  } catch {
    return 'none'
  }
}

/** Persisted atoms load before the first render, as in a components panel. Answers the workspace
 *  its `workspace` atoms were read for. */
async function loadPersisted(): Promise<string> {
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
  // `storage` atoms stay current when the worker, another panel or the editor tab changes their
  // key, as in a components panel. `plugin` and `workspace` ones are each page's own snapshot (the
  // layout of the tabs it shows): reloading another page's would make the two pages save their
  // own back and forth.
  const none = (): Promise<Legacy> => Promise.resolve({ plugin: {}, workspace: {} })
  storage.onDidChange(({ key }) => {
    const box = boxes.find((b) => b.options?.persist === 'storage' && b.key === key)
    if (box) void readStored(box, workspace, none)
  })
  return workspace
}

function Root() {
  const component = mountedComponent() ?? panel.default
  return (
    <>
      <div class="ms-panel ms-scroll">{(component as () => ComponentChildren)()}</div>
      <MenuHost />
    </>
  )
}

async function start(): Promise<void> {
  const style = document.createElement('style')
  style.textContent = PANEL_CSS
  document.head.appendChild(style)
  const root = document.getElementById('root')!

  // In the "studio" editor tab the page is a custom editor: Orca waits for it to ask for its
  // document. The tab only uses the file to exist, so the content is read and left alone.
  if (inStudioTab) void globalThis.orca.document?.get().catch(() => {})
  const workspace = await loadPersisted()
  // The sidebar panel follows the focused workspace, whose layout it shows: when another is
  // focused, the page starts again with that one's (a moment later, so this one's last save
  // lands). The editor tab stays with the workspace it opened in.
  if (!inStudioTab) {
    globalThis.orca.on('workspace.changed', ({ context }) => {
      if ((context?.workspaceId ?? 'none') !== workspace) setTimeout(() => location.reload(), 400)
    })
  }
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
