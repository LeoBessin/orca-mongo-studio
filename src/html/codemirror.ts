// The CodeMirror pieces the HTML panel uses, from the npm packages. The build points the shell
// editor's `vendor/codemirror.js` here too when it bundles the panel, so `editorTheme` and the
// panel share one copy of @codemirror/state (two copies refuse each other's extensions).
export { EditorState, EditorSelection, Compartment, StateEffect, StateField, Prec, Transaction } from '@codemirror/state'
export { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars, placeholder, Decoration, ViewPlugin } from '@codemirror/view'
export { defaultKeymap, history, historyKeymap, indentWithTab, insertNewlineAndIndent } from '@codemirror/commands'
export { syntaxHighlighting, HighlightStyle, bracketMatching, indentOnInput, foldGutter, foldKeymap, codeFolding, foldAll, unfoldAll, foldEffect, unfoldEffect, foldable, foldedRanges } from '@codemirror/language'
export { acceptCompletion, autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, startCompletion, completionStatus } from '@codemirror/autocomplete'
export { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search'
export { setDiagnostics, lintGutter } from '@codemirror/lint'
export { javascript } from '@codemirror/lang-javascript'
export { json } from '@codemirror/lang-json'
export { tags } from '@lezer/highlight'
export type { Extension, Text } from '@codemirror/state'
export type { ViewUpdate, KeyBinding } from '@codemirror/view'
export type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete'
export type { Diagnostic } from '@codemirror/lint'
