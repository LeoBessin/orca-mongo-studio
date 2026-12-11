// Mongo Studio in an editor tab: the "studio" custom editor runs the HTML panel full size. Custom
// editors open files, so the tab is backed by `.mongo-studio/studio.mongostudio` in the focused
// workspace, in a folder that ignores itself for git (its own `.gitignore` says `*`), and opened
// with `editor.open` (`workspace:read` to find the workspace, `workspace:write` to open it).
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'

export const STUDIO_DIR = '.mongo-studio'
export const STUDIO_FILE = 'studio.mongostudio'

const coded = (code: string, message: string): Error => Object.assign(new Error(message), { code })

/** Writes the folder and its files if they are missing; never overwrites them. */
export async function ensureStudioFile(workspacePath: string): Promise<void> {
  const dir = join(workspacePath, STUDIO_DIR)
  await mkdir(dir, { recursive: true })
  const write = (name: string, text: string) =>
    writeFile(join(dir, name), text, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    })
  await write('.gitignore', '# Written by Mongo Studio: nothing in this folder is committed.\n*\n')
  await write(STUDIO_FILE, '{ "mongoStudio": "Opens Mongo Studio in an editor tab. Safe to delete." }\n')
}

type ListedWorkspace = { id: string; name: string; path: string; branch: string | null; hostId: string | null }

/**
 * The `workspace.list` row of the focused workspace. The context's `workspaceId` was a list id
 * when tested, but Orca's events name a separate `workspaceListId`, so the two aren't promised to
 * match. Failing that: Orca's workspace ids end in the folder's path (`<repo id>::<path>`), and
 * failing that, the one row with the focused workspace's name and branch.
 */
export function focusedRow<W extends ListedWorkspace>(workspaces: readonly W[], context: { workspaceId?: string; displayName: string; branch: string }): W | undefined {
  const id = context.workspaceId
  const byName = workspaces.filter((w) => w.name === context.displayName && (w.branch ?? '') === context.branch)
  return workspaces.find((w) => w.id === id) ?? workspaces.find((w) => w.path === id || Boolean(id?.endsWith(`::${w.path}`))) ?? (byName.length === 1 ? byName[0] : undefined)
}

/** Opens Mongo Studio as a tab of the focused workspace. */
export async function openStudioTab(orca: OrcaWorkerApi): Promise<null> {
  if (!orca.host.has('editor.open') || !orca.host.has('workspace.list')) {
    throw coded('unavailable', 'This version of Orca cannot open Mongo Studio in a tab. Update Orca to use it.')
  }
  const context = await orca.host.call('workspace.readContext')
  if (!context?.workspaceId) throw coded('unavailable', 'Open a workspace in Orca first: Mongo Studio opens as one of its tabs.')
  const { workspaces } = await orca.host.call('workspace.list')
  const workspace = focusedRow(workspaces, context)
  if (!workspace) throw coded('unavailable', 'Orca did not list the focused workspace. Focus it again and retry.')
  if (workspace.hostId && workspace.hostId !== 'local') {
    throw coded('unavailable', `"${workspace.name}" is on another machine. Focus a workspace on this machine to open Mongo Studio in a tab.`)
  }
  await ensureStudioFile(workspace.path)
  await orca.host.call('editor.open', { workspaceId: workspace.id, path: `${STUDIO_DIR}/${STUDIO_FILE}` })
  return null
}
