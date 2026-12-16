// The panel's state: atoms, derived values and the render loop. Every change re-renders the
// panel's whole tree in one batch (page.tsx draws it); a view reads atoms with `read` as it
// renders and changes them with `set` or `update` from its handlers. Keyed atoms with a `persist`
// scope are loaded and saved by page.tsx.
import type { AtomOptions, JsonValue } from './types'

export type Box<T = unknown> = {
  value: T
  readonly initial: T
  key?: string
  options?: AtomOptions<T>
  compute?: () => T
  /** The change count `value` was computed at, for a derived atom. */
  at?: number
}
/** Read with `read()`. */
export type ReadonlyAtom<T> = Box<T>
/** Changed with `set()` or `update()`. */
export type Atom<T> = Box<T>

/** Bumped by every change; a derived atom recomputes when it was computed at an older count. */
let changes = 0
let scheduled = false
let renderer: (() => void) | null = null
const keyed = new Map<string, Box>()
/** Every atom made, so a new mount starts them all from their initial values (`resetAtoms`). */
const all: Box[] = []

/** State for this page. */
export function atom<T>(initial: T): Atom<T>
/** Named state, unique per plugin, optionally persisted (see AtomOptions). */
export function atom<T>(key: string, initial: T, options?: AtomOptions<T>): Atom<T>
export function atom<T>(keyOrInitial: string | T, initial?: T, options?: AtomOptions<T>): Atom<T> {
  if (arguments.length === 1) {
    const box: Box<T> = { value: keyOrInitial as T, initial: keyOrInitial as T }
    all.push(box as Box)
    return box
  }
  const key = keyOrInitial as string
  const existing = keyed.get(key)
  if (existing) return existing as Box<T>
  const box: Box<T> = { value: initial as T, initial: initial as T, key, ...(options ? { options } : {}) }
  keyed.set(key, box as Box)
  all.push(box as Box)
  return box
}

/** Computed from other atoms when read, after any change since it was last read. */
export function derived<T>(compute: () => T): ReadonlyAtom<T> {
  const box: Box<T> = { value: undefined as T, initial: undefined as T, compute, at: -1 }
  all.push(box as Box)
  return box
}

export function read<T>(box: ReadonlyAtom<T>): T {
  if (box.compute && box.at !== changes) {
    box.value = box.compute()
    box.at = changes
  }
  return box.value
}

/** Persists a keyed atom's new value; set by page.tsx once storage is wired. */
let persist: (box: Box) => void = () => {}
export function onPersist(fn: (box: Box) => void): void {
  persist = fn
}

export function set<T>(box: Atom<T>, value: T): void {
  if (box.compute) throw new Error('A derived atom is read-only.')
  if (Object.is(box.value, value)) return
  box.value = value
  changed()
  if (box.key) persist(box as Box)
}

export function update<T>(box: Atom<T>, updater: (previous: T) => T): void {
  set(box, updater(read(box)))
}

/** Sets a keyed atom from storage without writing it back. */
export function load(box: Box, value: unknown): void {
  if (Object.is(box.value, value)) return
  box.value = value
  changed()
}

export function keyedAtoms(): Box[] {
  return [...keyed.values()]
}

/** Every atom back to its initial value, and nothing persisted until page.tsx wires it again:
 *  a new page in the tests, as a new frame is in Orca. */
export function resetAtoms(): void {
  for (const box of all) {
    box.value = box.initial
    if (box.compute) box.at = -1
  }
  persist = () => {}
  changes++
}

let rendering = false
let warned = false
let streak = 0
let streakStart = 0

/** Something the tree reads changed: one render for every change made in the same task. */
export function changed(): void {
  changes++
  if (rendering && !warned) {
    warned = true
    console.warn('Mongo Studio: state changed while rendering', new Error().stack)
  }
  if (scheduled || !renderer) return
  scheduled = true
  // Renders that keep scheduling renders would never yield; past a few in a row, wait for a
  // task. A streak counts the renders of the last tenth of a second.
  const now = Date.now()
  if (now - streakStart > 100) {
    streak = 0
    streakStart = now
  }
  const defer = ++streak > 20
  const run = (): void => {
    scheduled = false
    renderer?.()
  }
  if (defer) setTimeout(run, 50)
  else queueMicrotask(run)
}

/** Whether a render is waiting to run, for the tests' `settled()`. */
export function renderPending(): boolean {
  return scheduled
}

/** What draws the page on a change; null stops drawing (the page is gone). */
export function setRenderer(fn: (() => void) | null): void {
  scheduled = false
  renderer = fn
    ? () => {
        rendering = true
        try {
          fn()
        } finally {
          rendering = false
        }
      }
    : null
}

/** JSON-safe copy for storage: a value that isn't plain JSON is not persisted. */
export function toJson(value: unknown): JsonValue | undefined {
  try {
    return JSON.parse(JSON.stringify(value)) as JsonValue
  } catch {
    return undefined
  }
}
