// What the panel asks Orca for, through the frame's `window.orca` (typed by `orca/frame`): the
// plugin's worker (requests and the events it posts), storage, settings, secrets, the save dialog
// and opening links. Each call reads `window.orca` when it runs, so the tests can give every
// mounted page a host of its own (testing.tsx).
import type { OrcaFrameApi } from 'orca/frame'
import type { Disposable, JsonValue } from './types'

const frame = (): OrcaFrameApi => globalThis.orca

/** Same as Orca's own error codes, for a call the frame can't make at all. */
function unavailable(what: string): Promise<never> {
  return Promise.reject(Object.assign(new Error(`${what} is not available`), { code: 'not_permitted' }))
}

/** The plugin's worker: `request` its handlers (src/protocol.ts), hear what it posts. */
export const plugin: OrcaFrameApi['plugin'] = {
  request: ((...args: unknown[]) => (frame().plugin.request as (...a: unknown[]) => Promise<unknown>)(...args)) as OrcaFrameApi['plugin']['request'],
  on: ((event: string, handler: (payload: never) => void) =>
    (frame().plugin.on as (e: string, h: (p: never) => void) => Disposable)(event, handler)) as OrcaFrameApi['plugin']['on']
}

/** The plugin's own storage, the same its worker uses. */
export const storage = {
  get: (key: string): Promise<JsonValue | null> => frame().storage.get(key) as Promise<JsonValue | null>,
  set: (key: string, value: JsonValue): Promise<void> => frame().storage.set(key, value),
  delete: (key: string): Promise<void> => frame().storage.delete(key),
  keys: (): Promise<string[]> => frame().storage.keys(),
  onDidChange: (listener: (change: { key: string }) => void): Disposable => frame().storage.onDidChange(listener)
}

/** The plugin's settings (orca-plugin.json `contributes.settings`), with their defaults. */
function getSetting(): Promise<Record<string, JsonValue>>
function getSetting(key: string): Promise<JsonValue | undefined>
function getSetting(key?: string): Promise<unknown> {
  return key === undefined ? frame().settings.get() : frame().settings.get(key)
}
export const settings = {
  get: getSetting,
  set: (key: string, value: JsonValue): Promise<void> => frame().settings.set(key, value),
  onDidChange: (listener: (change: { key: string }) => void): Disposable => frame().settings.onDidChange(listener)
}

/** The plugin's encrypted secrets. */
export const secrets = {
  get: (key: string): Promise<string | null> => frame().secrets.get(key),
  set: (key: string, value: string): Promise<void> => frame().secrets.set(key, value),
  delete: (key: string): Promise<void> => frame().secrets.delete(key)
}

/** The save dialog; needs a click or key press in the page first. */
export const files = {
  saveAs: (options: { suggestedName?: string; mimeType?: string; data: string | ArrayBuffer }): Promise<{ status: 'saved' | 'cancelled' }> => {
    const f = frame().files
    return f ? f.saveAs(options) : unavailable('saveAs')
  }
}

/** Opens a link in the browser; needs a click or key press in the page first. */
export function openExternal(url: string): Promise<unknown> {
  const s = frame().shell
  return s ? s.openExternal(url) : unavailable('openExternal')
}

/** A call to Orca itself (`workspace.readContext`). */
export function hostCall(method: string, params?: unknown): Promise<unknown> {
  return (frame().host.call as (m: string, p?: unknown) => Promise<unknown>)(method, params)
}

/** An event of the frame: `theme`, `workspace.changed`. */
export function onFrame(event: 'theme' | 'workspace.changed', handler: (payload: never) => void): Disposable {
  return (frame().on as (e: string, h: (p: never) => void) => Disposable)(event, handler)
}

/** The light or dark scheme of Orca's theme, from the class it puts on `<html>`. */
export function colorScheme(): 'light' | 'dark' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}
