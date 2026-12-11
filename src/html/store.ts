// The state half of the HTML panel's `orca` module: atoms, derived values and the render loop.
// Orca's components panel keeps this in its hidden guest; in the HTML panel it lives in the page,
// and every change re-renders the panel's whole tree in one batch, as Orca does.
import type { AtomOptions, JsonValue } from 'orca'

export type Box<T = unknown> = {
  value: T
  key?: string
  options?: AtomOptions<T>
  compute?: () => T
  /** The change count `value` was computed at, for a derived atom. */
  at?: number
}

/** Bumped by every change; a derived atom recomputes when it was computed at an older count. */
let changes = 0
let scheduled = false
let renderer: (() => void) | null = null
const keyed = new Map<string, Box>()

export function atom<T>(keyOrInitial: string | T, initial?: T, options?: AtomOptions<T>): Box<T> {
  if (arguments.length === 1) return { value: keyOrInitial as T }
  const key = keyOrInitial as string
  const existing = keyed.get(key)
  if (existing) return existing as Box<T>
  const box: Box<T> = { value: initial as T, key, ...(options ? { options } : {}) }
  keyed.set(key, box as Box)
  return box
}

export function derived<T>(compute: () => T): Box<T> {
  return { value: undefined as T, compute, at: -1 }
}

export function read<T>(box: Box<T>): T {
  if (box.compute && box.at !== changes) {
    box.value = box.compute()
    box.at = changes
  }
  return box.value
}

/** Persists a keyed atom's new value; set by the runtime once storage is wired. */
let persist: (box: Box) => void = () => {}
export function onPersist(fn: (box: Box) => void): void {
  persist = fn
}

export function set<T>(box: Box<T>, value: T): void {
  if (box.compute) throw new Error('A derived atom is read-only.')
  if (Object.is(box.value, value)) return
  box.value = value
  changed()
  if (box.key) persist(box as Box)
}

export function update<T>(box: Box<T>, updater: (previous: T) => T): void {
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

/** Something the tree reads changed: one render for every change made in the same task. */
export function changed(): void {
  changes++
  if (rendering && !warned) {
    warned = true
    console.warn('Mongo Studio: state changed while rendering', new Error().stack)
  }
  if (scheduled || !renderer) return
  scheduled = true
  // Renders that keep scheduling renders would never yield; past a few in a row, wait for a task.
  const defer = ++streak > 20
  const run = (): void => {
    scheduled = false
    rendering = true
    try {
      renderer?.()
    } finally {
      rendering = false
    }
  }
  if (defer) setTimeout(run, 50)
  else queueMicrotask(run)
}

let rendering = false
let warned = false
let streak = 0
// A render streak ends when the page gets a task of its own.
setInterval(() => {
  streak = 0
}, 100)

export function setRenderer(fn: () => void): void {
  renderer = () => {
    rendering = true
    try {
      fn()
    } finally {
      rendering = false
    }
  }
}

/** JSON-safe copy for storage: a value that isn't plain JSON is not persisted. */
export function toJson(value: unknown): JsonValue | undefined {
  try {
    return JSON.parse(JSON.stringify(value)) as JsonValue
  } catch {
    return undefined
  }
}
