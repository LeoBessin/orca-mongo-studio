// Module hooks for the panel tests (dev/test-panel.mjs): the TypeScript under src/ compiles with
// esbuild as dev/build.mjs bundles it (JSX for Preact), imports without an extension find their
// file, and the shell editor's pre-bundled CodeMirror is the npm packages, as in the bundle. The
// panel takes nothing from `orca` at run time: such an import fails here, as it would in the page.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, sep } from 'node:path'
import { transform } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// Compared with paths from fileURLToPath, which use the platform's separator.
const src = join(root, 'src') + sep
const SOURCE = /\.(?:ts|tsx|mts)$/

const isFile = (path) => existsSync(path) && statSync(path).isFile()

export async function resolve(specifier, context, next) {
  const parent = context.parentURL?.startsWith('file:') ? fileURLToPath(context.parentURL) : null
  const ours = parent?.startsWith(src)
  if (ours && (specifier === 'orca' || specifier.startsWith('orca/'))) {
    throw new Error(`${parent} imports "${specifier}" at run time: the panel uses src/ui/ (only \`import type\` from orca is allowed)`)
  }
  if (ours && /vendor\/codemirror\.js$/.test(specifier)) {
    return { url: pathToFileURL(join(src, 'ui/codemirror.ts')).href, shortCircuit: true }
  }
  if (ours && (specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../'))) {
    const base = join(dirname(parent), specifier)
    for (const path of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
      if (isFile(path)) return { url: pathToFileURL(path).href, shortCircuit: true }
    }
  }
  return next(specifier, context)
}

export async function load(url, context, next) {
  if (!url.startsWith('file:')) return next(url, context)
  const path = fileURLToPath(url)
  if (!path.startsWith(src) || !SOURCE.test(path)) return next(url, context)
  const { code } = await transform(readFileSync(path, 'utf8'), {
    loader: path.endsWith('.tsx') ? 'tsx' : 'ts',
    format: 'esm',
    target: 'es2022',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    sourcemap: 'inline',
    sourcefile: path
  })
  return { format: 'module', source: code, shortCircuit: true }
}
