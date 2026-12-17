// The editor's look, from Orca's theme variables only, so every Orca theme (light or dark)
// applies. Syntax colours mix the theme's own colours.
import { EditorView, HighlightStyle, syntaxHighlighting, tags as t, type Extension } from './vendor/codemirror.js'

/**
 * Syntax colours. Orca gives a plugin's frame its base colours only (background, foreground,
 * muted, accent, primary…), none for syntax, so these are fixed: One Light's hues on a light
 * theme and One Dark's on a dark one (Orca puts `light` or `dark` on <html>), each darkened or
 * lightened until it reaches 5:1 on Orca's background, card and muted grey, where code is drawn,
 * and 4.5:1 under the active line (WCAG AA is 4.5:1). Comments, punctuation and line numbers
 * take the theme's own muted foreground, which Orca keeps at 4.5:1 on its background and muted
 * colour, so a custom theme carries over there. `src/ui/contrast.spec.ts` checks the numbers.
 */
export const SYNTAX = {
  light: { keyword: '#a626a4', string: '#347233', number: '#845b01', function: '#0d58ee', property: '#016d9e', type: '#a24a00' },
  dark: { keyword: '#ca80df', string: '#98c379', number: '#d19a66', function: '#61afef', property: '#56b6c2', type: '#e5c07b' }
} as const

/**
 * Mongo Studio's own accent: the teal and violet of its icon. Teal marks where the eye should
 * land (the main action of a view, the open tab, the selected row, a switch that is on); violet
 * only joins it in the gradient edge (`--ms-brand-edge`) a tip and the open tab are drawn with.
 * `on` is the text on a teal fill. Light themes take darker shades so the text and the edges
 * read on white; `src/ui/contrast.spec.ts` checks them.
 */
export const BRAND = {
  light: { teal: '#0f766e', violet: '#7c3aed', on: '#ffffff' },
  dark: { teal: '#2dd4bf', violet: '#a78bfa', on: '#042f2e' }
} as const

const vars = (prefix: string, palette: Record<string, string>): string => Object.entries(palette).map(([k, v]) => `--ms-${prefix}${k}: ${v};`).join(' ')
const brand = (palette: { teal: string; violet: string; on: string }): string => `--ms-brand: ${palette.teal}; --ms-brand-violet: ${palette.violet}; --ms-brand-on: ${palette.on};`

/** The colours the panel and the editor share: syntax and the accent. */
export const PALETTE_CSS = `
:root { ${vars('syn-', SYNTAX.light)} ${brand(BRAND.light)} }
html.dark { ${vars('syn-', SYNTAX.dark)} ${brand(BRAND.dark)} }
`

/** How much of the text colour tints the line holding the cursor. */
export const ACTIVE_LINE_PCT = 6

export const PAGE_CSS = PALETTE_CSS + `
:root {
  color-scheme: light dark;
  /* The toolbar and the Output pane sit on the theme's muted grey, apart from the code on its
     background: its card colour is within a shade of the background in some themes (Midnight).
     Fields get an edge of their own for the same reason as the panel's (src/ui/style.ts). */
  --ms-chrome: var(--orca-muted);
  --ms-field-border: color-mix(in srgb, var(--orca-muted-foreground) 45%, var(--orca-background));
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body {
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--orca-background); color: var(--orca-foreground);
  font: 14px/1.4 var(--font-sans, system-ui, sans-serif);
}
button, select, input, textarea { font: inherit; color: inherit; }
.bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 8px 10px; border-bottom: 1px solid var(--orca-border); background: var(--ms-chrome);
}
.bar .grow { flex: 1; }
.bar label { display: inline-flex; align-items: center; gap: 4px; color: var(--orca-muted-foreground); font-size: 12px; }
/* The label text is secondary (12px); the controls inside it are page text, like the buttons. */
.bar label .field { font-size: 14px; color: var(--orca-foreground); }
.field[hidden], .btn[hidden] { display: none; }
.bar label .btn { font-size: 14px; color: var(--orca-secondary-foreground); }
.btn.icon { padding: 0 9px; min-width: 28px; }
.field {
  height: 28px; padding: 0 6px; border: 1px solid var(--ms-field-border); border-radius: var(--orca-radius);
  background: var(--orca-background); min-width: 0;
}
select.field { max-width: 200px; }
input.field { width: 160px; }
.field:focus-visible, .btn:focus-visible, textarea:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.btn {
  height: 28px; padding: 0 10px; border: 1px solid var(--orca-border); border-radius: var(--orca-radius);
  background: var(--orca-secondary); color: var(--orca-secondary-foreground); cursor: pointer; white-space: nowrap;
}
.btn:hover:not(:disabled) { background: var(--orca-accent); color: var(--orca-accent-foreground); }
/* Greyed by colour, not faded, so the label stays readable. */
.btn:disabled, .btn.danger:disabled, .btn.primary:disabled { cursor: default; color: var(--orca-muted-foreground); background: transparent; border-style: dashed; border-color: var(--orca-border); }
.btn.primary { background: var(--ms-brand); color: var(--ms-brand-on); border-color: transparent; font-weight: 500; }
.btn.primary:hover:not(:disabled) { background: color-mix(in srgb, var(--ms-brand) 85%, var(--orca-foreground)); color: var(--ms-brand-on); }
.btn.danger { color: var(--orca-destructive); }
.status { font-size: 12px; color: var(--orca-muted-foreground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.status.error { color: var(--orca-destructive); }
#editor { flex: 1 1 60%; min-height: 80px; overflow: hidden; }
#editor .cm-editor { height: 100%; }
.splitter { height: 5px; cursor: row-resize; background: var(--orca-border); flex: none; }
.splitter:hover { background: var(--orca-ring); }
.pane { flex: 0 0 auto; height: 38%; min-height: 60px; display: flex; flex-direction: column; background: var(--ms-chrome); color: var(--orca-foreground); }
.tabs { display: flex; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid var(--orca-border); }
.tab {
  border: 0; background: none; padding: 4px 10px; cursor: pointer; color: var(--orca-muted-foreground);
  border-bottom: 2px solid transparent; margin-bottom: -1px;
}
.tab[aria-selected="true"] { color: var(--orca-foreground); border-bottom-color: var(--ms-brand); }
.tabpanel { flex: 1; overflow: auto; padding: 8px; }
.tabpanel[hidden] { display: none; }
.mono, pre, textarea.sql { font-family: var(--ms-font, var(--font-mono, ui-monospace, monospace)); font-size: var(--ms-font-size, 13px); }
pre { margin: 0; white-space: pre-wrap; word-break: break-word; }
.entry { display: grid; grid-template-columns: 44px 1fr; gap: 6px; padding: 4px 0; border-bottom: 1px solid var(--orca-border); }
.entry:last-child { border-bottom: 0; }
.gutter { color: var(--orca-muted-foreground); font-size: 12px; text-align: right; padding-top: 1px; }
.gutter a { color: inherit; text-decoration: none; cursor: pointer; }
.gutter a:hover { color: var(--orca-foreground); text-decoration: underline; }
.summary { font-size: 12px; font-weight: 600; margin-bottom: 2px; }
.note { font-size: 12px; color: var(--orca-muted-foreground); margin-top: 2px; }
.entry.error pre { color: var(--orca-destructive); }
.entry.info pre { color: var(--orca-muted-foreground); font-style: italic; }
.runline { font-size: 12px; color: var(--orca-muted-foreground); padding-bottom: 4px; }
.empty { color: var(--orca-muted-foreground); font-size: 12px; padding: 4px 0; }
/* Shortcuts as keycaps and a few words, as the panel's KeyHints and Tip draw them. */
.hints { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; align-items: center; margin: 0 0 10px; }
.hints dd { margin: 0; color: var(--orca-foreground); }
.keys { display: inline-flex; align-items: center; gap: 4px; }
.keys .sep { font-size: 11px; }
.kbd {
  display: inline-block; font: 600 11px/16px var(--font-sans, system-ui, sans-serif); white-space: nowrap; padding: 0 6px; border-radius: 4px;
  color: var(--orca-foreground); background: var(--orca-background); border: 1px solid var(--ms-field-border); border-bottom-width: 2px;
}
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
.callout { border: 1px solid var(--orca-border); border-radius: var(--orca-radius); padding: 6px 8px; margin-bottom: 8px; font-size: 12px; }
.callout.error { border-color: var(--orca-destructive); color: var(--orca-destructive); }
.code { border: 1px solid var(--orca-border); border-radius: var(--orca-radius); padding: 8px; background: var(--orca-background); }
textarea.sql {
  width: 100%; min-height: 72px; resize: vertical; padding: 6px; border: 1px solid var(--ms-field-border);
  border-radius: var(--orca-radius); background: var(--orca-background);
}
ul.notes { margin: 6px 0 0; padding-left: 18px; font-size: 12px; color: var(--orca-muted-foreground); }
`

const mix = (a: string, pct: number, b = 'var(--orca-foreground)'): string => `color-mix(in srgb, ${a} ${pct}%, ${b})`

export function editorTheme(): Extension[] {
  const theme = EditorView.theme({
    '&': { color: 'var(--orca-foreground)', backgroundColor: 'var(--orca-background)', fontSize: 'var(--ms-font-size, 13px)' },
    '.cm-content': { fontFamily: 'var(--ms-font, var(--font-mono, ui-monospace, monospace))', caretColor: 'var(--orca-foreground)', lineHeight: 'var(--ms-line-height, 1.5)' },
    '.cm-scroller': { fontFamily: 'var(--ms-font, var(--font-mono, ui-monospace, monospace))' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--orca-foreground)' },
    // The theme's own colours, strong enough to see on its background and on its muted grey: the
    // selection from its primary colour (fainter when the field isn't focused), the cursor's line
    // from its text colour, since the accent colour is the background itself in some themes.
    '.cm-selectionBackground, ::selection': { backgroundColor: mix('var(--orca-primary)', 18, 'transparent') },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-focused ::selection': {
      backgroundColor: mix('var(--orca-primary)', 30, 'transparent')
    },
    '.cm-activeLine': { backgroundColor: mix('var(--orca-foreground)', ACTIVE_LINE_PCT, 'transparent') },
    '.cm-gutters': { backgroundColor: 'var(--orca-background)', color: 'var(--orca-muted-foreground)', border: 'none' },
    '.cm-activeLineGutter': { backgroundColor: mix('var(--orca-foreground)', ACTIVE_LINE_PCT, 'transparent'), color: 'var(--orca-foreground)' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: mix('var(--orca-primary)', 18, 'transparent'),
      outline: `1px solid ${mix('var(--orca-primary)', 70, 'transparent')}`,
      borderRadius: '2px'
    },
    '.cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket': {
      backgroundColor: mix('var(--orca-destructive)', 16, 'transparent'),
      outline: '1px solid var(--orca-destructive)',
      color: 'var(--orca-destructive)'
    },
    '.cm-selectionMatch': { backgroundColor: mix('var(--orca-primary)', 15, 'transparent') },
    '.cm-tooltip': { backgroundColor: 'var(--orca-popover)', color: 'var(--orca-popover-foreground)', border: '1px solid var(--orca-border)', borderRadius: 'var(--orca-radius)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--orca-accent)', color: 'var(--orca-accent-foreground)' },
    '.cm-completionDetail': { color: 'var(--orca-muted-foreground)', fontStyle: 'normal', marginLeft: '8px' },
    '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '600' },
    '.cm-panels': { backgroundColor: 'var(--orca-card)', color: 'var(--orca-card-foreground)' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--orca-border)' },
    '.cm-textfield': { backgroundColor: 'var(--orca-background)', border: '1px solid var(--ms-field-border, var(--orca-input))', borderRadius: 'var(--orca-radius)' },
    '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--orca-secondary)', color: 'var(--orca-secondary-foreground)', border: '1px solid var(--orca-border)', borderRadius: 'var(--orca-radius)' },
    '.cm-searchMatch': { backgroundColor: mix('var(--orca-primary)', 20, 'transparent') },
    '.cm-searchMatch-selected': { backgroundColor: mix('var(--orca-primary)', 40, 'transparent') },
    // A problem often marks one character: tinted as well as underlined, so it can't be missed.
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      backgroundColor: mix('var(--orca-destructive)', 16, 'transparent'),
      textDecoration: 'underline wavy var(--orca-destructive) 1.5px',
      textDecorationSkipInk: 'none',
      textUnderlineOffset: '3px'
    },
    '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--ms-warning, #b45309) 1.5px', textUnderlineOffset: '3px' },
    '.cm-diagnostic-error': { borderLeftColor: 'var(--orca-destructive)' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--orca-background)', border: '1px solid var(--orca-border)', color: 'var(--orca-foreground)' }
  })
  const highlight = HighlightStyle.define([
    { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.self], color: 'var(--ms-syn-keyword)' },
    { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--ms-syn-string)' },
    { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--ms-syn-number)' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--orca-muted-foreground)', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: 'var(--ms-syn-function)' },
    // Labels too: a script line `{ status: 1 }` parses as a block, its first key as a label.
    { tag: [t.propertyName, t.attributeName, t.labelName], color: 'var(--ms-syn-property)' },
    { tag: [t.typeName, t.className, t.namespace], color: 'var(--ms-syn-type)' },
    { tag: [t.variableName, t.definition(t.variableName)], color: 'var(--orca-foreground)' },
    { tag: [t.punctuation, t.bracket, t.operator], color: mix('var(--orca-foreground)', 75, 'var(--orca-muted-foreground)') },
    { tag: t.invalid, color: 'var(--orca-destructive)' }
  ])
  return [theme, syntaxHighlighting(highlight)]
}
