// Runs the panel tests, src/**/*.spec.tsx: the real panel page (src/ui/page.tsx) in happy-dom,
// driven by src/ui/testing.tsx. `npm test` runs them after `orca plugin test`, which can't: it
// lets panel code import only `orca` and relative files, never Preact or CodeMirror, and runs
// every *.test.* file, hence the other suffix.
//   node dev/test-panel.mjs [file …]     (MONGO_STUDIO_TEST_LOG=1 shows the page's console)
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function specs(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return e.name === 'vendor' ? [] : specs(path)
    return /\.spec\.tsx?$/.test(e.name) ? [relative(root, path)] : []
  })
}

const files = process.argv.length > 2 ? process.argv.slice(2) : specs(join(root, 'src')).sort()
if (!files.length) {
  console.error('No *.spec.tsx files under src/.')
  process.exit(1)
}
// --test-force-exit: a page's timers (a relative time ticking) would keep a file's run alive.
const result = spawnSync(process.execPath, ['--enable-source-maps', '--import', './dev/panel-test-register.mjs', '--test', '--test-force-exit', ...files], {
  cwd: root,
  stdio: 'inherit'
})
process.exit(result.status ?? 1)
