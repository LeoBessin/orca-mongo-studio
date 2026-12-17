// Mongo Studio's shell: a custom editor for .mongodb.js files. The file is the script; its header
// comment names the connection and database. The worker runs statements (see src/worker/shell.ts),
// output appears under the editor, and results open in the Mongo Studio panel's Shell tab, which
// pages through them with the panel's Table, Tree and JSON views. The Code and SQL tabs turn the
// statement under the cursor into driver code, and SQL into a statement.
import type { ConnectionSummary, ShellEntry } from '../protocol'
import { CODE_LANGUAGES, generateCode, type CodeLanguage } from '../shared/codegen'
import { statementAt } from '../shared/js-scan'
import { ShellCallError, operationFromStatement } from '../shared/shell-call'
import { SqlError, sqlToMql } from '../shared/sql-to-mql'
import { framePlatform, SHELL_EDITOR_KEYS, withoutOrcaKeys } from '../shared/keys'
import { cachedNames, shellCompletions, type NameSource } from './complete'
import { readHeader, startSync, writeHeader, type ScriptTarget } from './header'
import { editorTheme, PAGE_CSS } from './style'
import {
  autocompletion,
  bracketMatching,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  Compartment,
  crosshairCursor,
  defaultKeymap,
  drawSelection,
  dropCursor,
  EditorState,
  EditorView,
  foldGutter,
  foldKeymap,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSelectionMatches,
  highlightSpecialChars,
  history,
  historyKeymap,
  indentOnInput,
  indentWithTab,
  javascript,
  keymap,
  lineNumbers,
  lintGutter,
  Prec,
  rectangularSelection,
  search,
  searchKeymap,
  setDiagnostics,
  type Diagnostic
} from './vendor/codemirror.js'

// ---- Page ----

const style = document.createElement('style')
style.textContent = PAGE_CSS
document.head.append(style)

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  const { class: cls, ...rest } = props
  if (cls) node.className = cls
  Object.assign(node, rest)
  node.append(...children)
  return node
}

const connectionSelect = el('select', { class: 'field', title: 'Connection' })
// The database is a list of the connection's databases, with a button beside it to type a name
// that is not there yet. (An <input> with a <datalist> showed only the names starting with what
// the field held, so with a database chosen it offered that one alone, and its popup did not
// open reliably in Orca's editor frame.) The button is not an option of the list: arrow keys on a
// closed list change its value, and would land on it.
const dbSelect = el('select', { class: 'field', title: 'Database' })
const dbInput = el('input', { class: 'field', placeholder: 'new database name', title: 'A database name: Enter uses it, Escape goes back to the list', spellcheck: false, hidden: true })
const dbOther = el('button', { class: 'btn icon', title: 'Another database: type its name' }, '+')
let dbNames: string[] = []
let dbState: 'idle' | 'loading' | 'listed' | 'error' = 'idle'
/** The connection the database list was loaded for. */
let dbFor: string | undefined
/** The key the run shortcuts are held with, as CodeMirror reads `Mod` on this platform. */
const MOD = framePlatform(navigator) === 'darwin' ? '⌘' : 'Ctrl'
const runButton = el('button', { class: 'btn primary', title: `Run the selection, or the statement under the cursor (${MOD}+Enter)` }, '▶ Run')
const runAllButton = el('button', { class: 'btn', title: `Run the whole script (${MOD}+Shift+Enter)` }, 'Run script')
const stopButton = el('button', { class: 'btn danger', title: 'Stop the running script', disabled: true }, 'Stop')
const resetButton = el('button', { class: 'btn', title: 'Clear the variables the script defined' }, 'Clear variables')
const status = el('span', { class: 'status' })

const bar = el(
  'div',
  { class: 'bar' },
  el('label', {}, 'Connection', connectionSelect),
  el('label', {}, 'Database', dbSelect, dbInput, dbOther),
  runButton,
  runAllButton,
  stopButton,
  resetButton,
  el('span', { class: 'grow' }),
  status
)
const editorHost = el('div', { id: 'editor' })
const splitter = el('div', { class: 'splitter', title: 'Drag to resize' })

const TABS = ['output', 'code', 'sql'] as const
type PaneTab = (typeof TABS)[number]
const tabButtons = new Map<PaneTab, HTMLButtonElement>()
const panels = new Map<PaneTab, HTMLDivElement>()
const tabLabels: Record<PaneTab, string> = { output: 'Output', code: 'Code', sql: 'SQL' }
const tabRow = el('div', { class: 'tabs' })
tabRow.setAttribute('role', 'tablist')
const pane = el('div', { class: 'pane' }, tabRow)
for (const id of TABS) {
  const b = el('button', { class: 'tab' }, tabLabels[id])
  b.setAttribute('role', 'tab')
  b.addEventListener('click', () => showTab(id))
  tabButtons.set(id, b)
  tabRow.append(b)
  const p = el('div', { class: 'tabpanel' })
  p.setAttribute('role', 'tabpanel')
  panels.set(id, p)
  pane.append(p)
}
document.body.append(bar, editorHost, splitter, pane)

let currentTab: PaneTab = 'output'
function showTab(id: PaneTab): void {
  currentTab = id
  for (const t of TABS) {
    tabButtons.get(t)!.setAttribute('aria-selected', String(t === id))
    panels.get(t)!.hidden = t !== id
  }
  if (id === 'code') refreshCode()
}
showTab('output')

// The pane's height follows the splitter.
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent): void => {
    const h = Math.max(60, Math.min(window.innerHeight - 140, window.innerHeight - ev.clientY))
    pane.style.height = `${h}px`
  }
  const up = (): void => {
    splitter.removeEventListener('pointermove', move)
    splitter.removeEventListener('pointerup', up)
  }
  splitter.addEventListener('pointermove', move)
  splitter.addEventListener('pointerup', up)
})

function say(text: string, error = false): void {
  status.textContent = text
  status.title = text
  status.classList.toggle('error', error)
}

function errorText(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message)
  return String(error)
}

// ---- Typography from Orca's editor ----

type Typography = { cssFontFamily: string; fontSize: number; lineHeight: number }
/** Orca's typography reaches the editor as a theme, not only as CSS variables: CodeMirror keeps
 *  the line heights it measured and draws the line numbers from them, so a font that changes
 *  under it leaves the numbers out of step with the lines until it measures again. A new theme
 *  makes it measure. */
const typography = new Compartment()
let editorView: EditorView | undefined
function applyTypography(t: Typography): void {
  const root = document.documentElement.style
  const lineHeight = String(t.lineHeight > 4 ? `${t.lineHeight}px` : t.lineHeight || 1.5)
  root.setProperty('--ms-font', t.cssFontFamily)
  root.setProperty('--ms-font-size', `${t.fontSize}px`)
  root.setProperty('--ms-line-height', lineHeight)
  editorView?.dispatch({ effects: typography.reconfigure(EditorView.theme({ '&': { fontSize: `${t.fontSize}px` }, '.cm-scroller': { fontFamily: t.cssFontFamily, lineHeight } })) })
}
if (orca.host.has('editor.readTypography')) {
  orca.host.call('editor.readTypography').then(applyTypography, () => undefined)
  orca.on('editor.typography.changed', (t) => applyTypography(t))
}

// ---- Connections and the script's target ----

let connections: ConnectionSummary[] = []
let target: ScriptTarget = { connection: '', db: '' }
let names: (NameSource & { clear(): void }) | undefined

function connectionId(): string | undefined {
  return connections.find((c) => c.name === target.connection)?.id
}

function renderConnections(): void {
  const chosen = target.connection
  connectionSelect.replaceChildren(el('option', { value: '' }, connections.length ? 'Choose a connection…' : 'No saved connections'))
  for (const c of connections) connectionSelect.append(el('option', { value: c.name }, `${c.name}${c.group ? ` (${c.group})` : ''}`))
  if (chosen && !connections.some((c) => c.name === chosen)) connectionSelect.append(el('option', { value: chosen }, `${chosen} (not found)`))
  connectionSelect.value = chosen
}

function renderDatabases(): void {
  const chosen = target.db
  const options: HTMLOptionElement[] = []
  if (!chosen) options.push(el('option', { value: '' }, !connectionId() ? 'Choose a connection first' : dbState === 'loading' ? 'Loading databases…' : 'Choose a database…'))
  for (const n of dbNames) options.push(el('option', { value: n }, n))
  // A name the script uses that the list does not have: new (created on the first write) only
  // when the list loaded; while loading, or when it could not, it is just the name.
  if (chosen && !dbNames.includes(chosen)) options.push(el('option', { value: chosen }, dbState === 'listed' ? `${chosen} (new)` : chosen))
  if (dbState === 'error') options.push(el('option', { value: '', disabled: true }, 'Could not list the databases'))
  dbSelect.replaceChildren(...options)
  dbSelect.value = chosen
  dbSelect.disabled = !connectionId()
  dbOther.disabled = !connectionId()
}

/** Shows the name field in place of the list, to type a database the list does not have. */
function typeDatabase(typing: boolean): void {
  dbSelect.hidden = typing
  dbOther.hidden = typing
  dbInput.hidden = !typing
  if (typing) {
    dbInput.value = ''
    dbInput.focus()
  } else renderDatabases()
}

let dbRequest = 0
async function loadDatabases(): Promise<void> {
  const id = connectionId()
  const mine = ++dbRequest
  dbFor = id
  dbNames = []
  dbState = id ? 'loading' : 'idle'
  renderDatabases()
  if (!id) return
  try {
    const { names } = await orca.plugin.request('shell.databases', { connectionId: id }, { timeoutMs: 60000 })
    if (mine !== dbRequest) return
    dbNames = names
    dbState = 'listed'
  } catch (error) {
    if (mine !== dbRequest) return
    dbState = 'error'
    say(`Could not list databases: ${errorText(error)}`, true)
  }
  renderDatabases()
}

function resetNames(): void {
  const id = connectionId()
  const db = target.db
  names = id && db ? cachedNames((collection) => orca.plugin.request('shell.complete', { connectionId: id, db, ...(collection ? { collection } : {}) }, { timeoutMs: 30000 })) : undefined
}

function setTarget(next: ScriptTarget, fromFile: boolean): void {
  const connectionChanged = next.connection !== target.connection
  target = next
  if (connectionSelect.value !== next.connection) renderConnections()
  if (dbSelect.value !== next.db && document.activeElement !== dbInput) renderDatabases()
  resetNames()
  if (connectionChanged) void loadDatabases()
  if (!fromFile) writeTargetToFile()
  refreshCode()
}

async function loadConnections(): Promise<void> {
  try {
    const state = await orca.plugin.request('connections.state')
    connections = state.connections
    renderConnections()
    void loadDatabases()
    resetNames()
  } catch (error) {
    say(`Mongo Studio could not list connections: ${errorText(error)}`, true)
  }
}

connectionSelect.addEventListener('change', () => setTarget({ ...target, connection: connectionSelect.value }, false))
// Arrow keys on a closed list fire a change for each database passed; each change would rewrite
// the script's header. The choice is kept once the list has been still for a moment, or at once
// when it loses focus or a run starts.
const DB_SETTLE_MS = 400
let dbPending: ReturnType<typeof setTimeout> | undefined
function flushDatabase(): void {
  if (dbPending === undefined) return
  clearTimeout(dbPending)
  dbPending = undefined
  if (dbSelect.value !== target.db) setTarget({ ...target, db: dbSelect.value }, false)
}
dbSelect.addEventListener('change', () => {
  if (dbPending !== undefined) clearTimeout(dbPending)
  dbPending = setTimeout(flushDatabase, DB_SETTLE_MS)
})
dbSelect.addEventListener('blur', flushDatabase)
dbOther.addEventListener('click', () => typeDatabase(true))
function useTypedDatabase(): void {
  const name = dbInput.value.trim()
  if (name) setTarget({ ...target, db: name }, false)
  typeDatabase(false)
}
dbInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    useTypedDatabase()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    typeDatabase(false)
    dbSelect.focus()
  }
})
// Losing focus keeps the field open with what was typed: switching windows mid-name must not
// write a half-typed database into the script. Enter uses it; Escape goes back to the list.
orca.plugin.on('connections.changed', (state) => {
  connections = state.connections
  renderConnections()
  resetNames()
  // The script's connection may have just appeared, been renamed to its name, or gone.
  if (connectionId() !== dbFor) void loadDatabases()
  else renderDatabases()
})

// ---- The editor ----

const doc = await startSync()
const readOnly = new Compartment()
let applyingOutside = false

const view = new EditorView({
  parent: editorHost,
  state: EditorState.create({
    doc: doc.value,
    extensions: [
      lineNumbers(),
      foldGutter(),
      lintGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ override: [shellCompletions(() => names)], activateOnTyping: true }),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      highlightSelectionMatches(),
      search({ top: true }),
      javascript(),
      editorTheme(),
      typography.of([]),
      readOnly.of(EditorState.readOnly.of(doc.readOnly)),
      Prec.highest(
        keymap.of([
          { key: SHELL_EDITOR_KEYS.runCurrent, run: () => (void runCurrent(), true) },
          { key: SHELL_EDITOR_KEYS.runAll, run: () => (void runAll(), true) }
        ])
      ),
      // CodeMirror's defaults, less the keys Orca uses (Mod+L, and the fold keys that switch tabs).
      keymap.of(withoutOrcaKeys([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab], framePlatform(navigator))),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && !applyingOutside) {
          doc.change(u.state.doc.toString())
          followHeader()
        }
        if (u.selectionSet || u.docChanged) scheduleCode()
      })
    ]
  })
})
editorView = view

doc.onReplace((value) => {
  applyingOutside = true
  const head = Math.min(view.state.selection.main.head, value.length)
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value }, selection: { anchor: head } })
  applyingOutside = false
  followHeader()
})

function followHeader(): void {
  const h = readHeader(view.state.doc.toString())
  if (h.connection !== target.connection || h.db !== target.db) setTarget({ connection: h.connection, db: h.db }, true)
}

function writeTargetToFile(): void {
  if (doc.readOnly) return
  const text = view.state.doc.toString()
  const next = writeHeader(text, target)
  if (next === text) return
  // Change only the header line, so the cursor and undo history stay put.
  const h = readHeader(text)
  if (h.line < 0) {
    view.dispatch({ changes: { from: 0, insert: next.slice(0, next.length - text.length) } })
  } else {
    const line = view.state.doc.line(h.line + 1)
    const newLine = next.split('\n')[h.line]!
    view.dispatch({ changes: { from: line.from, to: line.to, insert: newLine } })
  }
}

// ---- Running ----

let running: string | undefined
let diagnostics: Diagnostic[] = []
const output = panels.get('output')!
/** Keys as keycaps joined by +, as the panel draws them (its Keys component). */
function keycaps(...keys: string[]): HTMLElement {
  return el('span', { class: 'keys' }, ...keys.flatMap((k, i) => [...(i ? [el('span', { class: 'sep' }, '+')] : []), el('kbd', { class: 'kbd' }, k)]))
}
output.append(
  el(
    'div',
    { class: 'empty' },
    el('dl', { class: 'hints' }, el('dt', {}, keycaps(MOD, 'Enter')), el('dd', {}, 'Run the selection, or the statement under the cursor'), el('dt', {}, keycaps(MOD, 'Shift', 'Enter')), el('dd', {}, 'Run the whole script')),
    'Results open in the Mongo Studio panel’s Shell tab.'
  )
)

function setRunning(id: string | undefined): void {
  running = id
  runButton.disabled = runAllButton.disabled = id !== undefined
  stopButton.disabled = id === undefined
  resetButton.disabled = id !== undefined
}

function jumpTo(line: number): void {
  const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)))
  view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true })
  view.focus()
}

function gutter(line: number | undefined): HTMLElement {
  const g = el('div', { class: 'gutter' })
  if (line) {
    const a = el('a', { title: `Go to line ${line}` }, `L${line}`)
    a.addEventListener('click', () => jumpTo(line))
    g.append(a)
  }
  return g
}

function renderEntry(e: ShellEntry): HTMLElement {
  const body = el('div')
  if (e.kind === 'result') {
    if (e.summary) body.append(el('div', { class: 'summary' }, e.resultIndex !== undefined ? `${e.summary} · result ${e.resultIndex + 1} in the panel’s Shell tab` : e.summary))
    body.append(el('pre', {}, e.text))
    if (e.note) body.append(el('div', { class: 'note' }, e.note))
    return el('div', { class: 'entry result' }, gutter(e.line), body)
  }
  body.append(el('pre', {}, e.text))
  return el('div', { class: `entry ${e.kind}` }, gutter(e.kind === 'error' ? e.line : undefined), body)
}

function markError(e: Extract<ShellEntry, { kind: 'error' }>): void {
  if (!e.line || e.line > view.state.doc.lines) return
  const line = view.state.doc.line(e.line)
  const from = e.column ? Math.min(line.from + e.column - 1, line.to) : line.from
  diagnostics = [{ from, to: Math.max(line.to, from), severity: 'error', message: e.text }]
  view.dispatch(setDiagnostics(view.state, diagnostics))
}

let starting = false

async function run(code: string, line: number, column: number, what: string): Promise<void> {
  if (running || starting) return
  flushDatabase()
  const id = connectionId()
  if (!target.connection || !id) {
    say(target.connection ? `There is no saved connection named “${target.connection}”.` : 'Choose a connection first.', true)
    connectionSelect.focus()
    return
  }
  if (!target.db) {
    say('Choose a database first.', true)
    dbSelect.focus()
    return
  }
  showTab('output')
  diagnostics = []
  view.dispatch(setDiagnostics(view.state, []))
  const header = el('div', { class: 'runline' }, `${what} on ${target.connection} › ${target.db}…`)
  output.replaceChildren(header)
  say('Running…')
  let runId: string
  starting = true
  runButton.disabled = runAllButton.disabled = true
  try {
    runId = (await orca.plugin.request('shell.run', { connectionId: id, db: target.db, code, line, column }, { timeoutMs: 120000 })).runId
  } catch (error) {
    output.append(renderEntry({ kind: 'error', text: errorText(error) }))
    say('Did not run.', true)
    runButton.disabled = runAllButton.disabled = false
    return
  } finally {
    starting = false
  }
  setRunning(runId)
  let after = 0
  let errors = 0
  try {
    for (;;) {
      const p = await orca.plugin.request('shell.poll', { runId, after }, { timeoutMs: 60000 })
      let firstNew: HTMLElement | undefined
      const firstBatch = after === 0
      for (const e of p.entries) {
        const node = renderEntry(e)
        firstNew ??= node
        output.append(node)
        if (e.kind === 'error') {
          errors++
          markError(e)
        }
      }
      after += p.entries.length
      // The top of what just arrived (its summary, not the end of a long result); the first
      // batch shows from the run's own line.
      if (firstBatch) output.scrollTop = 0
      else firstNew?.scrollIntoView({ block: 'start' })
      if (p.done) {
        const secs = p.ms >= 1000 ? `${(p.ms / 1000).toFixed(1)} s` : `${p.ms} ms`
        header.textContent = `${what} on ${target.connection} › ${p.db} · ${secs}`
        if (after === 0) output.append(el('div', { class: 'empty' }, 'Done. Nothing to show: declarations and statements without a value print nothing.'))
        say(errors ? 'Stopped at an error.' : `Done in ${secs}.`, errors > 0)
        break
      }
    }
  } catch (error) {
    output.append(renderEntry({ kind: 'error', text: `Lost track of the run: ${errorText(error)}` }))
    say('Lost track of the run.', true)
  } finally {
    setRunning(undefined)
  }
}

function runCurrent(): Promise<void> {
  const state = view.state
  const sel = state.selection.main
  if (!sel.empty) {
    const line = state.doc.lineAt(sel.from)
    return run(state.sliceDoc(sel.from, sel.to), line.number, sel.from - line.from + 1, 'Ran the selection')
  }
  const text = state.doc.toString()
  const s = statementAt(text, sel.head)
  if (!s) {
    say('Put the cursor in a statement, or select code to run.', true)
    return Promise.resolve()
  }
  return run(s.text, s.line, s.column, `Ran line ${s.line}`)
}

function runAll(): Promise<void> {
  return run(view.state.doc.toString(), 1, 1, 'Ran the script')
}

runButton.addEventListener('click', () => void runCurrent())
runAllButton.addEventListener('click', () => void runAll())
stopButton.addEventListener('click', () => {
  if (running) void orca.plugin.request('shell.cancel', { runId: running }).catch((error) => say(errorText(error), true))
})
resetButton.addEventListener('click', () => {
  void orca.plugin.request('shell.reset').then(
    () => say('Variables cleared.'),
    (error) => say(errorText(error), true)
  )
})

// ---- Copy and save ----

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = el('textarea', { value: text })
    area.style.cssText = 'position:fixed;opacity:0'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}

const EXTENSIONS: Record<CodeLanguage, string> = { mongosh: 'mongodb.js', node: 'js', python: 'py', java: 'java', csharp: 'cs', php: 'php', ruby: 'rb' }

// ---- Code tab ----

const LANGUAGE_KEY = 'shell.codeLanguage'
const codePanel = panels.get('code')!
const languageSelect = el('select', { class: 'field', title: 'Language' })
for (const l of CODE_LANGUAGES) languageSelect.append(el('option', { value: l.value }, l.label))
languageSelect.value = 'node'
const copyCode = el('button', { class: 'btn' }, 'Copy')
const saveCode = el('button', { class: 'btn' }, 'Save as…')
const codeInfo = el('div')
const codeOut = el('pre', { class: 'code' })
codePanel.append(el('div', { class: 'row' }, el('label', {}, 'Language ', languageSelect), copyCode, saveCode), codeInfo, codeOut)
orca.storage.get(LANGUAGE_KEY).then(
  (v) => {
    if (typeof v === 'string' && CODE_LANGUAGES.some((l) => l.value === v)) {
      languageSelect.value = v
      refreshCode()
    }
  },
  () => undefined
)
languageSelect.addEventListener('change', () => {
  void orca.storage.set(LANGUAGE_KEY, languageSelect.value).catch(() => undefined)
  refreshCode()
})

let codeTimer: ReturnType<typeof setTimeout> | undefined
function scheduleCode(): void {
  if (currentTab !== 'code') return
  clearTimeout(codeTimer)
  codeTimer = setTimeout(refreshCode, 250)
}

function refreshCode(): void {
  if (currentTab !== 'code') return
  const state = view.state
  const sel = state.selection.main
  const text = sel.empty ? statementAt(state.doc.toString(), sel.head)?.text : state.sliceDoc(sel.from, sel.to)
  copyCode.disabled = saveCode.disabled = true
  if (!text) {
    codeInfo.replaceChildren(el('div', { class: 'empty' }, 'Put the cursor in a find or aggregate statement to see it as code.'))
    codeOut.textContent = ''
    return
  }
  try {
    const op = operationFromStatement(text, target.db || 'test')
    codeOut.textContent = generateCode(op, languageSelect.value as CodeLanguage)
    codeInfo.replaceChildren(el('div', { class: 'note' }, `${op.kind} on ${op.db}.${op.collection}`))
    copyCode.disabled = saveCode.disabled = false
  } catch (error) {
    codeOut.textContent = ''
    codeInfo.replaceChildren(el('div', { class: error instanceof ShellCallError ? 'empty' : 'callout error' }, errorText(error)))
  }
}

copyCode.addEventListener('click', () => {
  void copyText(codeOut.textContent ?? '').then((ok) => say(ok ? 'Code copied.' : 'Could not copy: select the code and copy it.', !ok))
})
saveCode.addEventListener('click', () => {
  const lang = languageSelect.value as CodeLanguage
  const save = orca.files?.saveAs
  if (!save) {
    say('Saving needs the Orca desktop app.', true)
    return
  }
  void save({ suggestedName: `query.${EXTENSIONS[lang]}`, mimeType: 'text/plain', data: codeOut.textContent ?? '' }).then(
    (r) => say(r.status === 'saved' ? 'Saved.' : 'Not saved.'),
    (error) => say(errorText(error), true)
  )
})

// ---- SQL tab ----

const sqlPanel = panels.get('sql')!
const sqlInput = el('textarea', { class: 'sql', spellcheck: false, placeholder: "SELECT status, COUNT(*) AS n FROM orders WHERE total > 100 GROUP BY status ORDER BY n DESC" })
const sqlInsert = el('button', { class: 'btn' }, 'Insert into script')
const sqlRun = el('button', { class: 'btn primary' }, '▶ Run')
const sqlOut = el('div')
const sqlActions = el('div', { class: 'row' }, sqlRun, sqlInsert)
sqlActions.style.marginTop = '6px'
sqlPanel.append(sqlInput, sqlActions, sqlOut)
let translated: string | undefined

function translate(): void {
  translated = undefined
  const sql = sqlInput.value
  sqlInsert.disabled = sqlRun.disabled = true
  if (!sql.trim()) {
    sqlOut.replaceChildren(el('div', { class: 'empty' }, 'Type a SELECT to translate it to MongoDB. Joins become $lookup, GROUP BY becomes $group.'))
    return
  }
  try {
    const r = sqlToMql(sql, target.db || 'test')
    translated = r.shell
    const parts: Node[] = [el('pre', { class: 'code' }, r.shell)]
    if (r.notes.length) parts.push(el('ul', { class: 'notes' }, ...r.notes.map((n) => el('li', {}, n))))
    sqlOut.replaceChildren(...parts)
    sqlInsert.disabled = sqlRun.disabled = false
  } catch (error) {
    sqlOut.replaceChildren(el('div', { class: 'callout error' }, error instanceof SqlError ? error.message : errorText(error)))
  }
}
sqlInput.addEventListener('input', translate)
translate()
sqlInsert.addEventListener('click', () => {
  if (!translated || doc.readOnly) return
  const state = view.state
  const line = state.doc.lineAt(state.selection.main.head)
  const at = line.text.trim() ? line.to : line.from
  const insert = `${line.text.trim() ? '\n' : ''}${translated}\n`
  view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length - 1 } })
  view.focus()
})
sqlRun.addEventListener('click', () => {
  if (translated) void run(translated, 1, 1, 'Ran the SQL translation')
})

// ---- Start ----

view.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(doc.readOnly)) })
if (doc.readOnly) say('This file is read only.')
const first = readHeader(doc.value)
target = { connection: first.connection, db: first.db }
renderDatabases()
void loadConnections()
view.focus()
