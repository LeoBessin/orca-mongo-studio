// The panel's code components, both on CodeMirror:
// - CodeView: read-only code, highlighted, with arrays and objects that fold from the gutter,
//   "Fold all", "Fold to level 2" (one line per document in a page of results) and "Unfold all".
//   Copying still copies the full text: folding only hides lines.
// - CodeInput: an editable code field (the query bar, the pipeline text, a whole document):
//   highlighting, suggestions filtered on the word before the cursor (`wordChars`), inside a
//   string (`quotes`) only those that can be written there, diagnostics underlined, and `rows`/`maxRows` with Enter or
//   Cmd/Ctrl+Enter submitting; line numbers and folding when asked for.
import { useEffect, useId, useLayoutEffect, useRef } from 'preact/hooks'
import {
  acceptCompletion, Annotation, autocompletion, c, csharp, ensureSyntaxTree, javascriptLanguage, LanguageSupport, java, python, ruby, StreamLanguage, bracketMatching, codeFolding, Compartment, completionKeymap, defaultKeymap,
  drawSelection, EditorState, EditorView, foldAll, foldEffect, foldGutter, foldKeymap, foldable, foldedRanges, highlightSpecialChars,
  history, historyKeymap, insertNewlineAndIndent, javascript, json, keymap, lineNumbers, placeholder as placeholderExt, Prec,
  setDiagnostics, unfoldAll, type Completion, type CompletionContext, type CompletionResult, type Diagnostic, type Extension
} from './codemirror'
import { editorTheme } from '../editor/style'
import { foldSummary, insideString, wordPattern } from '../shared/code-text'
import type { CodeInputProps, CodeViewProps } from './types'

const IS_MAC = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')

function language(name: string | undefined): Extension[] {
  switch (name) {
    case 'json':
      return [json()]
    case 'javascript':
    case 'js':
    case 'node':
    case 'typescript':
    case 'ts':
    case 'mongo':
      return [javascript({ typescript: name === 'typescript' || name === 'ts' })]
    case 'python':
      return [StreamLanguage.define(python)]
    case 'ruby':
      return [StreamLanguage.define(ruby)]
    case 'java':
      return [StreamLanguage.define(java)]
    case 'csharp':
      return [StreamLanguage.define(csharp)]
    // No PHP mode in CodeMirror's legacy set; C-like keywords, strings and numbers still color.
    case 'php':
      return [StreamLanguage.define(c)]
    default:
      return []
  }
}

/**
 * A code field holds one expression (a filter `{ a: 1, b: 2 }`, a statement `db.c.find()`), so
 * JavaScript parses it as one: as a script, a leading `{` would open a block, making `a:` a label
 * and `b` a variable.
 */
function fieldLanguage(name: string | undefined): Extension[] {
  if (name === 'javascript' || name === 'js' || name === 'mongo' || name === 'node') {
    return [new LanguageSupport(javascriptLanguage.configure({ top: 'SingleExpression' }))]
  }
  return language(name)
}

// ---- CodeView ----

function foldPlaceholder(): Extension {
  return codeFolding({
    preparePlaceholder: (state, range) => foldSummary(state.doc.sliceString(range.from - 1, range.to + 1)),
    placeholderDOM: (_view, onclick, prepared) => {
      const el = document.createElement('span')
      el.className = 'cm-foldPlaceholder'
      el.textContent = `… ${String(prepared)} …`
      el.title = 'Unfold'
      el.onclick = onclick
      return el
    }
  })
}

/** Every foldable range whose opening bracket sits at `level` (1 is the outermost). */
function rangesAtLevel(state: EditorState, level: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  const text = state.doc.toString()
  const depthAt = new Map<number, number>()
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{' || c === '[') {
      depth++
      depthAt.set(i, depth)
    } else if (c === '}' || c === ']') depth--
  }
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n)
    const range = foldable(state, line.from, line.to)
    if (range && depthAt.get(range.from - 1) === level) out.push(range)
  }
  return out
}

/** CodeMirror parses as the view scrolls; folding past what it has parsed needs the rest first. */
function parseAll(view: EditorView): void {
  ensureSyntaxTree(view.state, view.state.doc.length, 2000)
}

function foldLevel(view: EditorView, level: number): void {
  parseAll(view)
  unfoldAll(view)
  const effects = rangesAtLevel(view.state, level).map((r) => foldEffect.of(r))
  if (effects.length) view.dispatch({ effects })
}

/** The first line of each fold, to fold the same places again after the text is replaced. */
function foldedLines(state: EditorState): number[] {
  const lines: number[] = []
  foldedRanges(state).between(0, state.doc.length, (from) => {
    lines.push(state.doc.lineAt(from).number)
  })
  return lines
}

export function CodeView(props: CodeViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const config = `${props.language ?? ''}|${props.lineNumbers ?? false}|${props.wrap ?? false}`
  const lines = props.code.split('\n').length
  const foldsAny = lines > 1 && (props.language === 'json' || props.language === 'javascript')

  useEffect(() => {
    const extensions: Extension[] = [
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      // Focusable, so keyboard users can select and copy.
      EditorView.contentAttributes.of({ tabindex: '0', ...(props.label ? { 'aria-label': props.label } : {}) }),
      highlightSpecialChars(),
      drawSelection(),
      ...language(props.language),
      ...editorTheme(),
      foldPlaceholder(),
      foldGutter({ openText: '▾', closedText: '▸' }),
      keymap.of(foldKeymap),
      ...(props.lineNumbers && !props.wrap ? [lineNumbers()] : []),
      ...(props.wrap ? [EditorView.lineWrapping] : [])
    ]
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: props.code, extensions }) })
    view.current = v
    // For tests and DevTools, as CodeInput's `msInput`.
    Object.assign(host.current!, { msView: v })
    return () => {
      v.destroy()
      view.current = null
    }
  }, [config])

  useEffect(() => {
    const v = view.current
    if (!v || v.state.doc.toString() === props.code) return
    const keep = foldedLines(v.state)
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: props.code } })
    const effects = keep
      .filter((n) => n <= v.state.doc.lines)
      .map((n) => foldable(v.state, v.state.doc.line(n).from, v.state.doc.line(n).to))
      .filter((r): r is { from: number; to: number } => r !== null)
      .map((r) => foldEffect.of(r))
    if (effects.length) v.dispatch({ effects })
  }, [props.code])

  return (
    <figure class="ms-codeview">
      {props.label || foldsAny ? (
        <figcaption>
          {props.label ? <span class="ms-truncate">{props.label}</span> : null}
          {foldsAny ? (
            <span class="ms-fold-actions">
              <button type="button" title="Fold every array and object" onClick={() => {
                if (!view.current) return
                parseAll(view.current)
                foldAll(view.current)
              }}>Fold all</button>
              <button type="button" title="Fold what sits two levels in: one line per document in a list of documents" onClick={() => view.current && foldLevel(view.current, 2)}>Level 2</button>
              <button type="button" title="Unfold everything" onClick={() => view.current && unfoldAll(view.current)}>Unfold all</button>
            </span>
          ) : null}
        </figcaption>
      ) : null}
      <div ref={host} class="ms-cm" data-max-height={props.maxHeight ?? 'md'} />
    </figure>
  )
}

// ---- CodeInput ----

/** Marks the text a changed `value` puts in a CodeInput: the view's own, not typed, so not sent
 *  back with `onChange` (which would also change state while the page renders). */
const fromValue = Annotation.define<boolean>()

const KIND_TYPE = { field: 'property', operator: 'keyword', function: 'function', keyword: 'keyword', value: 'constant' } as const
const LINE_HEIGHT = 20

export function CodeInput(props: CodeInputProps) {
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(props)
  latest.current = props
  const seen = useRef(props.value)
  /** Texts sent with onChange that the plugin has not echoed back yet. */
  const sent = useRef<string[]>([])
  const editable = useRef(new Compartment())
  const rows = Math.max(1, props.rows ?? 1)
  const maxRows = Math.max(rows, props.maxRows ?? (rows === 1 ? 1 : rows))

  useEffect(() => {
    const submit = (v: EditorView): boolean => {
      const p = latest.current
      if (!p.onSubmit) return false
      p.onSubmit(v.state.doc.toString())
      return true
    }
    const source = (context: CompletionContext): CompletionResult | null => {
      const p = latest.current
      const items = p.completions ?? []
      if (!items.length) return null
      const before = context.state.doc.sliceString(Math.max(0, context.pos - 200), context.pos)
      const word = wordPattern(p.wordChars ?? '_$.').exec(before)?.[0] ?? ''
      if (!context.explicit && !word) return null
      // Inside a string, typing offers only what is written there (a field path, `'$total'`), as
      // it reads inside the quotes; Ctrl+Space offers everything.
      const inString = insideString(context.state.doc.toString(), context.pos, p.quotes ?? '')
      const offered = inString && !context.explicit ? items.filter((c) => c.quoted !== undefined) : items
      if (!offered.length) return null
      const options: Completion[] = offered.map((c) => {
        const apply = inString && c.quoted !== undefined ? c.quoted : c.insert
        return { label: c.label, ...(c.detail ? { detail: c.detail } : {}), ...(apply ? { apply } : {}), type: KIND_TYPE[c.kind ?? 'keyword'] }
      })
      return { from: context.pos - word.length, options, validFor: wordPattern(p.wordChars ?? '_$.') }
    }
    const extensions: Extension[] = [
      history(),
      drawSelection(),
      highlightSpecialChars(),
      bracketMatching(),
      // No auto-closed brackets, as in Orca's CodeInput: the panel reads an unclosed bracket as
      // a query still being typed, and holds its error until Run.
      ...fieldLanguage(props.language),
      ...editorTheme(),
      ...(props.lineNumbers ? [lineNumbers()] : []),
      ...(props.fold ? [foldPlaceholder(), foldGutter({ openText: '▾', closedText: '▸' }), keymap.of(foldKeymap)] : []),
      EditorView.lineWrapping,
      editable.current.of(EditorView.editable.of(!props.disabled)),
      EditorView.contentAttributes.of({ 'aria-label': props.label, id }),
      ...(props.placeholder ? [placeholderExt(props.placeholder)] : []),
      autocompletion({ override: [source], icons: false, activateOnTyping: true }),
      Prec.high(
        keymap.of([
          { key: 'Mod-Enter', run: submit },
          // Tab takes a suggestion, as Enter does; with none open it leaves the field.
          { key: 'Tab', run: acceptCompletion },
          { key: 'Shift-Enter', run: insertNewlineAndIndent },
          // A one-line field never takes a line break from Enter, with or without a submit.
          { key: 'Enter', run: (v) => (rows === 1 ? (submit(v), true) : insertNewlineAndIndent(v)) }
        ])
      ),
      keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of((u) => {
        if (!u.docChanged || u.transactions.every((tr) => tr.annotation(fromValue))) return
        const text = u.state.doc.toString()
        if (latest.current.onChange) {
          sent.current.push(text)
          if (sent.current.length > 200) sent.current.shift()
          latest.current.onChange(text)
        }
        // Diagnostics describe the text the plugin last saw: hide them until it sees this one.
        // Not from inside this update: CodeMirror refuses a dispatch while one runs.
        if (text !== latest.current.value) queueMicrotask(() => u.view.dispatch(setDiagnostics(u.view.state, [])))
      })
    ]
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({ doc: props.value ?? props.defaultValue ?? '', extensions })
    })
    view.current = v
    // For tests and DevTools: the view and the latest props, from the field's element.
    Object.assign(host.current!, { msInput: { view: v, props: () => latest.current } })
    return () => {
      v.destroy()
      view.current = null
    }
  }, [props.language, rows, props.lineNumbers, props.fold, IS_MAC])

  // A changed `value` replaces the text; an echo of what was typed does not, even a late one
  // that arrives after more typing (what Orca's `$edit` acknowledgements do for its fields).
  useLayoutEffect(() => {
    const v = view.current
    if (!v || props.value === undefined || props.value === seen.current) return
    seen.current = props.value
    const doc = v.state.doc.toString()
    const echo = sent.current.indexOf(props.value)
    if (echo !== -1) {
      sent.current.splice(0, echo + 1)
      return
    }
    if (doc === props.value) return
    const head = Math.min(v.state.selection.main.head, props.value.length)
    v.dispatch({ changes: { from: 0, to: doc.length, insert: props.value }, selection: { anchor: head }, annotations: fromValue.of(true) })
  }, [props.value])

  useEffect(() => {
    view.current?.dispatch({ effects: editable.current.reconfigure(EditorView.editable.of(!props.disabled)) })
  }, [props.disabled])

  useEffect(() => {
    const v = view.current
    if (!v) return
    const text = v.state.doc.toString()
    const shown = props.value === undefined || props.value === text ? (props.diagnostics ?? []) : []
    const diagnostics: Diagnostic[] = shown
      .filter((d) => d.from >= 0 && d.to <= text.length && d.from <= d.to)
      .map((d) => ({ from: d.from, to: Math.max(d.to, Math.min(text.length, d.from + 1)), message: d.message, severity: d.tone === 'warning' ? 'warning' : 'error' }))
    v.dispatch(setDiagnostics(v.state, diagnostics))
  }, [props.diagnostics, props.value])

  return (
    <div class="ms-field">
      {props.labelHidden ? null : <label class="ms-label" for={id}>{props.label}</label>}
      <div
        ref={host}
        class="ms-codeinput"
        aria-invalid={props.invalid || undefined}
        style={{ '--ms-min-h': `${rows * LINE_HEIGHT + 10}px`, '--ms-max-h': `${maxRows * LINE_HEIGHT + 10}px` }}
      />
    </div>
  )
}
