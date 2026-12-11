// What the components panel kept, read for the HTML panel's first run: the keys Orca uses in
// panel-state.json, and the plugin's own data folder found by a value it writes.
import '../worker'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, describe, test } from 'orca/testing'
import { legacyAtoms, readLegacyPanelState } from './panel-state'

const prefix = (workspace: string) => `workspace/${createHash('sha256').update(workspace).digest('hex').slice(0, 16)}/`

describe("the components panel's saved state", () => {
  test("keeps the plugin's atoms and this workspace's, and nothing that isn't a stored value", () => {
    const ws = 'repo::/home/me/app'
    const all = {
      'plugin/mongo-studio.pageSize': { version: 0, value: 100 },
      [`${prefix(ws)}mongo-studio.layout`]: { version: 1, value: { view: 'tree' } },
      [`${prefix('other::/x')}mongo-studio.layout`]: { version: 1, value: { view: 'x' } },
      'plugin/broken': 42
    }
    assert.deepEqual(legacyAtoms(all, ws), {
      plugin: { 'mongo-studio.pageSize': { version: 0, value: 100 } },
      workspace: { 'mongo-studio.layout': { version: 1, value: { view: 'tree' } } }
    })
    assert.deepEqual(legacyAtoms(null, ws), { plugin: {}, workspace: {} })
  })

  test("finds its own data folder by what it writes, reads it once, and answers nothing when it can't", async () => {
    const root = await mkdtemp(join(tmpdir(), 'ms-panel-state-'))
    try {
      const store = new Map<string, unknown>()
      const mine = join(root, 'plugins-data', 'local.mongo-studio')
      await mkdir(mine, { recursive: true })
      await mkdir(join(root, 'plugins-data', 'someone.else'), { recursive: true })
      await writeFile(join(root, 'plugins-data', 'someone.else', 'storage.json'), '{}')
      const orca = {
        storage: {
          set: async (key: string, value: unknown) => {
            store.set(key, value)
            await writeFile(join(mine, 'storage.json'), JSON.stringify(Object.fromEntries(store)))
          },
          delete: async (key: string) => void store.delete(key)
        }
      } as unknown as OrcaWorkerApi
      await writeFile(join(mine, 'panel-state.json'), JSON.stringify({ 'plugin/mongo-studio.codeLanguage': { version: 0, value: 'python' } }))
      const state = await readLegacyPanelState(orca, 'ws', root)
      assert.deepEqual(state.plugin, { 'mongo-studio.codeLanguage': { version: 0, value: 'python' } })
      assert.equal(store.has('html-panel.probe'), false, 'the probe is removed')
      assert.deepEqual(await readLegacyPanelState(orca, 'ws', undefined), { plugin: {}, workspace: {} })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
