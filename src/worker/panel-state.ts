// What the components panel kept, for the HTML panel's first run: Orca stores a components panel's
// `plugin` and `workspace` atoms in the plugin's data folder (`panel-state.json`, keyed
// `plugin/<key>` and `workspace/<sha256(workspace id), 16 hex>/<key>`; see Orca's
// src/main/plugins/panels/panel-lifetime/plugin-panel-state.ts). The plugin API has no call for
// them, so this reads that file, read-only, and never relies on it: any surprise answers nothing,
// and the panel starts from its defaults as it would anyway.
import { createHash, randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { JsonValue } from '../shared/ejson-view'

export type StoredAtom = { version: number; value: JsonValue }
export type LegacyPanelState = { plugin: Record<string, StoredAtom>; workspace: Record<string, StoredAtom> }

const NONE: LegacyPanelState = { plugin: {}, workspace: {} }
const PROBE = 'html-panel.probe'

function isStored(v: unknown): v is StoredAtom {
  return typeof v === 'object' && v !== null && typeof (v as StoredAtom).version === 'number' && 'value' in v
}

/** The atoms of one panel-state.json for a workspace id. Pure; tested in panel-state.test.ts. */
export function legacyAtoms(all: unknown, workspace: string): LegacyPanelState {
  if (typeof all !== 'object' || all === null) return NONE
  const prefix = `workspace/${createHash('sha256').update(workspace).digest('hex').slice(0, 16)}/`
  const out: LegacyPanelState = { plugin: {}, workspace: {} }
  for (const [key, value] of Object.entries(all as Record<string, unknown>)) {
    if (!isStored(value)) continue
    if (key.startsWith('plugin/')) out.plugin[key.slice('plugin/'.length)] = value
    else if (workspace && key.startsWith(prefix)) out.workspace[key.slice(prefix.length)] = value
  }
  return out
}

/**
 * This plugin's own data folder, found by the one `storage.json` that holds a value it just wrote:
 * the worker doesn't know its plugin key (`local.…` for a dev folder, the publisher's when
 * installed). `dataRoot` is Orca's user data folder.
 */
async function ownDataFolder(orca: OrcaWorkerApi, dataRoot: string): Promise<string | null> {
  const root = join(dataRoot, 'plugins-data')
  const nonce = randomUUID()
  await orca.storage.set(PROBE, nonce)
  try {
    for (const name of await readdir(root)) {
      const text = await readFile(join(root, name, 'storage.json'), 'utf8').catch(() => '')
      if (text.includes(nonce)) return join(root, name)
    }
    return null
  } finally {
    await orca.storage.delete(PROBE)
  }
}

/** Found once per data folder. */
const folders = new Map<string, Promise<string | null>>()

/** The components panel's atoms for `workspace`, or none when they can't be found. */
export async function readLegacyPanelState(orca: OrcaWorkerApi, workspace: string, dataRoot = process.env.ORCA_USER_DATA_PATH): Promise<LegacyPanelState> {
  if (!dataRoot) return NONE
  try {
    let found = folders.get(dataRoot)
    if (!found) folders.set(dataRoot, (found = ownDataFolder(orca, dataRoot)))
    const dir = await found
    if (!dir) return NONE
    const text = await readFile(join(dir, 'panel-state.json'), 'utf8').catch(() => null)
    return text === null ? NONE : legacyAtoms(JSON.parse(text), workspace)
  } catch {
    return NONE
  }
}
