// Opening Mongo Studio in an editor tab: the file it opens, written once in a folder git ignores,
// and the host calls that find the focused workspace and open the file there.
import '../worker'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, describe, test } from 'orca/testing'
import { ensureStudioFile, focusedRow, openStudioTab, STUDIO_DIR, STUDIO_FILE } from './studio-tab'

type Workspace = { id: string; name: string; path: string; hostId: string | null }

function fakeOrca(focused: string | null, workspaces: Workspace[], calls: unknown[][]): OrcaWorkerApi {
  const answers: Record<string, unknown> = {
    'workspace.readContext': focused ? { workspaceId: focused, branch: 'main', displayName: 'w', terminals: [] } : null,
    'workspace.list': { workspaces, truncated: false },
    'editor.open': { opened: true }
  }
  return {
    host: {
      has: (method: string) => method in answers,
      call: async (method: string, params?: unknown) => {
        calls.push([method, params])
        return answers[method]
      }
    }
  } as unknown as OrcaWorkerApi
}

describe('Mongo Studio in a tab', () => {
  test('the file is written once, beside a .gitignore that keeps the folder out of git', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ms-studio-'))
    try {
      await ensureStudioFile(root)
      assert.equal(await readFile(join(root, STUDIO_DIR, '.gitignore'), 'utf8'), '# Written by Mongo Studio: nothing in this folder is committed.\n*\n')
      await writeFile(join(root, STUDIO_DIR, STUDIO_FILE), 'kept')
      await ensureStudioFile(root)
      assert.equal(await readFile(join(root, STUDIO_DIR, STUDIO_FILE), 'utf8'), 'kept', 'never overwritten')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('opens the file in the focused workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ms-studio-'))
    try {
      const calls: unknown[][] = []
      await openStudioTab(fakeOrca('w2', [{ id: 'w1', name: 'a', path: '/nowhere', hostId: 'local' }, { id: 'w2', name: 'b', path: root, hostId: 'local' }], calls))
      assert.deepEqual(calls.at(-1), ['editor.open', { workspaceId: 'w2', path: `${STUDIO_DIR}/${STUDIO_FILE}` }])
      assert.ok((await readFile(join(root, STUDIO_DIR, STUDIO_FILE), 'utf8')).includes('mongoStudio'))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('refuses with a sentence when no workspace is focused, or it is on another machine', async () => {
    const calls: unknown[][] = []
    await assert.rejects(openStudioTab(fakeOrca(null, [], calls)), /Open a workspace in Orca first/)
    await assert.rejects(openStudioTab(fakeOrca('w1', [{ id: 'w1', name: 'remote', path: '/srv', hostId: 'ssh:box' }], calls)), /"remote" is on another machine/)
    assert.equal(calls.some(([m]) => m === 'editor.open'), false)
  })
})

describe("the focused workspace's row", () => {
  const rows = [
    { id: 'r::/a', name: 'a', path: '/a', branch: 'main', hostId: 'local' },
    { id: 'r::/b', name: 'b', path: '/b', branch: 'dev', hostId: 'local' }
  ]
  test('by id, then by the path the id ends in, then by name and branch', () => {
    assert.equal(focusedRow(rows, { workspaceId: 'r::/b', displayName: 'x', branch: 'x' })?.path, '/b')
    assert.equal(focusedRow(rows, { workspaceId: 'other::/a', displayName: 'x', branch: 'x' })?.path, '/a')
    assert.equal(focusedRow(rows, { workspaceId: 'zzz', displayName: 'b', branch: 'dev' })?.path, '/b')
    assert.equal(focusedRow(rows, { workspaceId: 'zzz', displayName: 'c', branch: 'dev' }), undefined)
  })
})
