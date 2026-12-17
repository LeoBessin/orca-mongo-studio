// The panel's look, drawn from the frame's theme variables (`--orca-*`), so every Orca theme,
// light or dark, applies. It matches Orca's own panels: sizes follow Tailwind's scale as Orca's
// do (text-sm 14px, text-xs 12px; gaps xs 4, sm 8, md 12, lg 16).
//
// Every component takes its state and status colours from the `--ms-*` tokens below, never from
// a colour of its own: the accent (`--ms-brand`, the icon's teal, from ../editor/style.ts),
// hover, selected and keyboard focus, info, success, warning and danger (each a colour, its text
// and its tint), and the sunken and raised surfaces. src/ui/contrast.spec.ts checks them against
// Orca's default themes.
import { PALETTE_CSS } from '../editor/style'

/** Status colours Orca's theme doesn't have (danger is its `destructive`). Full strength for
 *  edges and dots; text and tints are mixed from them (`STATUS_TEXT_PCT`, `STATUS_TINT_PCT`). */
export const STATUS = {
  light: { info: '#2563eb', success: '#15803d', warning: '#b45309' },
  dark: { info: '#60a5fa', success: '#4ade80', warning: '#fbbf24' }
} as const
/** Status text is pulled this far toward the text colour, so it reads on its own tint too. */
export const STATUS_TEXT_PCT = 80
/** How much of a status colour tints the background behind a callout or a box. */
export const STATUS_TINT_PCT = 10
/** How much of the theme's muted colour secondary text keeps; the rest is the text colour. */
export const MUTED_TEXT_PCT = 75
/** How much of the accent fills a selected row, and a selected row under the mouse (hover is
 *  7% of the text colour). */
export const SELECTED_PCT = 22
export const SELECTED_HOVER_PCT = 28
/** Surfaces: a sunken well (a segmented control's track) is the text colour over the background;
 *  a raised one (its thumb) is the background itself on a light theme and lifts toward the text
 *  colour on a dark one, where a shadow alone would not show. */
export const SUNKEN_PCT = 6
/** A card (a Section) lifts off the background by this much of the text colour. */
export const SURFACE_PCT = 3
export const RAISED_DARK_PCT = 14
/** A field's fill (text colour over the background) and edge (muted text over the background). */
export const FIELD_FILL_PCT = 4
export const FIELD_BORDER_PCT = 45

const statusVars = (palette: Record<string, string>): string => Object.entries(palette).map(([k, v]) => `--ms-${k}: ${v};`).join(' ')
const derived = ['info', 'success', 'warning', 'danger']
  .map((k) => `--ms-${k}-text: color-mix(in srgb, var(--ms-${k}) ${STATUS_TEXT_PCT}%, var(--orca-foreground)); --ms-${k}-bg: color-mix(in srgb, var(--ms-${k}) ${STATUS_TINT_PCT}%, var(--orca-background));`)
  .join('\n  ')

export const PANEL_CSS = PALETTE_CSS + `
:root {
  color-scheme: light dark;
  --ms-radius: var(--orca-radius, 6px);
  --ms-mono: var(--orca-font-mono, var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace));
  --ms-sans: var(--orca-font-sans, var(--font-sans, system-ui, sans-serif));
  /* States, from the theme's text, primary and ring colours rather than its accent colour, which
     is its muted grey in Orca's light theme and barely shows. Selected is a flat fill twice as
     strong as hover; focus is a 2px ring a step darker (or lighter) than the theme's. */
  --ms-hover: color-mix(in srgb, var(--orca-foreground) 7%, transparent);
  --ms-selected: color-mix(in srgb, var(--ms-brand) ${SELECTED_PCT}%, transparent);
  --ms-selected-hover: color-mix(in srgb, var(--ms-brand) ${SELECTED_HOVER_PCT}%, transparent);
  --ms-focus: color-mix(in srgb, var(--orca-ring) 55%, var(--orca-foreground));
  /* Secondary text (hints, descriptions, headers, captions): the theme's muted colour a step
     toward its text colour, so it stays at 4.5:1 on cards, tints and selected rows as well. */
  --ms-muted-text: color-mix(in srgb, var(--orca-muted-foreground) ${MUTED_TEXT_PCT}%, var(--orca-foreground));
  /* Fields (inputs, selects, code fields, a switch's track): a fill and an edge of their own,
     from the theme's text colours. Its --input is an edge colour in some themes and a fill
     close to the background in others (Midnight), where fields vanished into the panel. */
  --ms-field: color-mix(in srgb, var(--orca-foreground) ${FIELD_FILL_PCT}%, var(--orca-background));
  --ms-field-border: color-mix(in srgb, var(--orca-muted-foreground) ${FIELD_BORDER_PCT}%, var(--orca-background));
  /* Status */
  ${statusVars(STATUS.light)}
  --ms-danger: var(--orca-destructive, #dc2626);
  ${derived}
  /* The accent's edge, blue → violet → teal: a tip's border and the open tab's underline. */
  --ms-brand-edge: linear-gradient(120deg, var(--ms-info), var(--ms-brand-violet), var(--ms-brand));
  /* Surfaces, and the shadow under a raised one: a hairline and a soft drop on a light theme,
     a top highlight and a darker drop on a dark one. */
  --ms-sunken: color-mix(in srgb, var(--orca-foreground) ${SUNKEN_PCT}%, var(--orca-background));
  --ms-surface: color-mix(in srgb, var(--orca-foreground) ${SURFACE_PCT}%, var(--orca-background));
  --ms-raised: var(--orca-background);
  --ms-raised-shadow: 0 0 0 1px color-mix(in srgb, var(--orca-foreground) 8%, transparent), 0 1px 2px color-mix(in srgb, #000 12%, transparent);
  /* Tip: a neutral fill inside the accent's edge, its own button in violet. */
  --ms-tip-bg: color-mix(in srgb, var(--orca-foreground) 3%, var(--orca-background));
  --ms-tip-text: color-mix(in srgb, var(--ms-brand-violet) ${STATUS_TEXT_PCT}%, var(--orca-foreground));
}
html.dark {
  ${statusVars(STATUS.dark)}
  --ms-raised: color-mix(in srgb, var(--orca-foreground) ${RAISED_DARK_PCT}%, var(--orca-background));
  --ms-raised-shadow: inset 0 1px 0 color-mix(in srgb, var(--orca-foreground) 8%, transparent), 0 1px 3px color-mix(in srgb, #000 60%, transparent);
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body {
  background: var(--orca-background); color: var(--orca-foreground);
  font: 14px/20px var(--ms-sans); -webkit-font-smoothing: antialiased;
}
button, select, input, textarea { font: inherit; color: inherit; }
#root { height: 100%; }
.ms-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow-y: auto; padding: 12px; }
.ms-panel::-webkit-scrollbar, .ms-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.ms-panel::-webkit-scrollbar-thumb, .ms-scroll::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--orca-foreground) 18%, transparent); border-radius: 4px; }
.ms-panel::-webkit-scrollbar-track, .ms-scroll::-webkit-scrollbar-track, .ms-panel::-webkit-scrollbar-corner, .ms-scroll::-webkit-scrollbar-corner { background: transparent; }
.ms-icon { width: 16px; height: 16px; flex: none; }
:focus-visible { outline: none; }
.ms-focus:focus-visible, .ms-btn:focus-visible, .ms-tab:focus-visible, .ms-switch:focus-visible, .ms-row:focus-visible, .ms-link:focus-visible {
  outline: 2px solid var(--ms-focus); outline-offset: 1px;
}

/* Layout */
[data-gap=none] { gap: 0; } [data-gap=xs] { gap: 4px; } [data-gap=sm] { gap: 8px; } [data-gap=md] { gap: 12px; } [data-gap=lg] { gap: 16px; }
.ms-stack, .ms-row, .ms-box { display: flex; min-width: 0; }
.ms-stack { flex-direction: column; }
.ms-stack[data-align=default], .ms-box[data-align=default] { align-items: stretch; }
.ms-stack[data-align=default] > .ms-btn, .ms-box[data-align=default] > .ms-btn { align-self: flex-start; }
[data-align=start] { align-items: flex-start; } [data-align=center] { align-items: center; }
[data-align=end] { align-items: flex-end; } [data-align=stretch] { align-items: stretch; }
[data-justify=center] { justify-content: center; } [data-justify=end] { justify-content: flex-end; } [data-justify=between] { justify-content: space-between; }
[data-wrap=true] { flex-wrap: wrap; }
.ms-box > * { min-width: 0; }
.ms-box[data-layout=column] { flex-direction: column; }
.ms-box[data-layout=row] { flex-direction: row; }
.ms-box[data-layout=grid], .ms-grid-layout { display: grid; }
[data-columns="1"] { grid-template-columns: repeat(1, minmax(0, 1fr)); } [data-columns="2"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
[data-columns="3"] { grid-template-columns: repeat(3, minmax(0, 1fr)); } [data-columns="4"] { grid-template-columns: repeat(4, minmax(0, 1fr)); }
[data-columns="5"] { grid-template-columns: repeat(5, minmax(0, 1fr)); } [data-columns="6"] { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.ms-grid-layout > * { min-width: 0; }
.ms-grid-layout[data-min=xs] { grid-template-columns: repeat(auto-fill, minmax(5rem, 1fr)); }
.ms-grid-layout[data-min=sm] { grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr)); }
.ms-grid-layout[data-min=md] { grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); }
.ms-grid-layout[data-min=lg] { grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); }
.ms-box[data-px=xs] { padding-left: 4px; padding-right: 4px; } .ms-box[data-px=sm] { padding-left: 8px; padding-right: 8px; }
.ms-box[data-px=md] { padding-left: 12px; padding-right: 12px; } .ms-box[data-px=lg] { padding-left: 16px; padding-right: 16px; }
.ms-box[data-py=xs] { padding-top: 4px; padding-bottom: 4px; } .ms-box[data-py=sm] { padding-top: 8px; padding-bottom: 8px; }
.ms-box[data-py=md] { padding-top: 12px; padding-bottom: 12px; } .ms-box[data-py=lg] { padding-top: 16px; padding-bottom: 16px; }
.ms-box[data-margin=xs] { margin: 4px; } .ms-box[data-margin=sm] { margin: 8px; } .ms-box[data-margin=md] { margin: 12px; } .ms-box[data-margin=lg] { margin: 16px; }
.ms-box[data-grow=true] { flex-grow: 1; } .ms-box[data-grow=false] { flex-grow: 0; }
.ms-box[data-shrink=true] { flex-shrink: 1; } .ms-box[data-shrink=false] { flex-shrink: 0; }
.ms-box[data-scroll=x] { overflow-x: auto; } .ms-box[data-scroll=y] { overflow-y: auto; } .ms-box[data-scroll=both] { overflow: auto; }
.ms-box[data-border=neutral] { border: 1px solid var(--orca-border); }
.ms-box[data-border=accent] { border: 1px solid var(--orca-primary); }
.ms-box[data-border=danger] { border: 1px solid var(--ms-danger); }
.ms-box[data-border=success] { border: 1px solid var(--ms-success); }
.ms-box[data-border=warning] { border: 1px solid var(--ms-warning); }
.ms-box[data-radius=sm] { border-radius: calc(var(--ms-radius) - 2px); } .ms-box[data-radius=md] { border-radius: var(--ms-radius); }
.ms-box[data-radius=lg] { border-radius: calc(var(--ms-radius) + 2px); } .ms-box[data-radius=full] { border-radius: 9999px; }
.ms-box[data-bg=muted], .ms-box[data-bg=neutral] { background: var(--orca-muted); }
.ms-box[data-bg=card] { background: var(--orca-card); color: var(--orca-card-foreground); }
.ms-box[data-bg=accent] { background: var(--ms-info-bg); }
.ms-box[data-bg=danger] { background: var(--ms-danger-bg); }
.ms-box[data-bg=success] { background: var(--ms-success-bg); }
.ms-box[data-bg=warning] { background: var(--ms-warning-bg); }
.ms-sep { flex: none; background: var(--orca-border); height: 1px; width: 100%; }
.ms-sep[data-orientation=vertical] { width: 1px; height: auto; align-self: stretch; }

/* Text */
.ms-text { min-width: 0; overflow-wrap: anywhere; color: var(--orca-foreground); }
.ms-text[data-inline=false] { display: block; }
.ms-text[data-size=md] { font-size: 16px; line-height: 24px; } .ms-text[data-size=sm] { font-size: 14px; line-height: 20px; } .ms-text[data-size=xs] { font-size: 12px; line-height: 16px; }
[data-tone=accent] { color: var(--orca-primary); } [data-tone=danger] { color: var(--ms-danger-text); }
[data-tone=muted] { color: var(--ms-muted-text); } [data-tone=success] { color: var(--ms-success-text); } [data-tone=warning] { color: var(--ms-warning-text); }
.ms-text[data-weight=medium] { font-weight: 500; } .ms-text[data-weight=semibold] { font-weight: 600; }
.ms-truncate, .ms-text[data-truncate=true] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ms-h1 { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.ms-h2 { margin: 0; font-size: 14px; line-height: 20px; font-weight: 600; }
.ms-h3 { margin: 0; font-size: 12px; line-height: 16px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ms-muted-text); }
.ms-muted { color: var(--ms-muted-text); }
.ms-xs { font-size: 12px; line-height: 16px; }
.ms-code { font-family: var(--ms-mono); font-size: 12px; background: var(--orca-muted); border-radius: 4px; padding: 2px 4px; }
.ms-pre { margin: 0; overflow-x: auto; font-family: var(--ms-mono); font-size: 12px; background: var(--orca-muted); border: 1px solid var(--orca-border); border-radius: var(--ms-radius); padding: 8px; }
.ms-link { background: none; border: 0; padding: 0; color: var(--orca-primary); cursor: pointer; text-underline-offset: 4px; }
.ms-link:hover { text-decoration: underline; }

/* Buttons */
.ms-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none; white-space: nowrap;
  height: 28px; padding: 0 10px; border-radius: var(--ms-radius); border: 1px solid transparent;
  font-size: 13px; font-weight: 500; cursor: pointer; background: transparent; color: var(--orca-foreground);
  transition: background-color .12s, color .12s, border-color .12s;
}
.ms-btn .ms-icon { width: 15px; height: 15px; }
.ms-btn[data-size=xs] { height: 24px; padding: 0 8px; font-size: 12px; gap: 4px; }
.ms-btn[data-size=xs] .ms-icon { width: 13px; height: 13px; }
.ms-btn[data-size=md] { height: 32px; padding: 0 14px; font-size: 14px; }
.ms-btn[data-icon-only] { padding: 0; width: 28px; }
.ms-btn[data-icon-only][data-size=xs] { width: 24px; } .ms-btn[data-icon-only][data-size=md] { width: 32px; }
.ms-btn[data-variant=outline] { border-color: var(--orca-border); background: var(--orca-background); }
.ms-btn[data-variant=outline]:hover, .ms-btn[data-variant=ghost]:hover { background: var(--ms-hover); }
.ms-btn[data-variant=secondary] { background: var(--orca-secondary); color: var(--orca-secondary-foreground); }
.ms-btn[data-variant=secondary]:hover { background: color-mix(in srgb, var(--orca-secondary) 80%, var(--orca-foreground)); }
/* The main action of a view, in the accent, lifted by a highlight along its top edge. */
.ms-btn[data-variant=default] {
  background: var(--ms-brand); color: var(--ms-brand-on);
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 22%, transparent), 0 1px 2px color-mix(in srgb, var(--ms-brand) 30%, transparent);
}
.ms-btn[data-variant=default]:hover { background: color-mix(in srgb, var(--ms-brand) 85%, var(--orca-foreground)); }
.ms-btn[data-variant=destructive] { background: var(--ms-danger); color: var(--orca-destructive-foreground, #fff); }
.ms-btn[data-variant=destructive]:hover { background: color-mix(in srgb, var(--ms-danger) 90%, var(--orca-background)); }
.ms-btn[data-variant=destructive-chip] { color: var(--ms-danger-text); border-color: color-mix(in srgb, var(--ms-danger) 45%, transparent); background: var(--ms-danger-bg); }
.ms-btn[data-variant=destructive-chip]:hover { background: color-mix(in srgb, var(--ms-danger) 18%, var(--orca-background)); }
/* Disabled controls are greyed by colour rather than faded: the theme's muted text (4.5:1 on its
   muted grey, Orca checks) on that grey, behind a dashed edge, so they read as inactive and stay
   readable. Ghost buttons have no background or edge to change. */
.ms-btn:disabled { cursor: default; pointer-events: none; color: var(--orca-muted-foreground); }
.ms-btn:disabled:not([data-variant=ghost]) { background: var(--orca-muted); border: 1px dashed var(--orca-border); box-shadow: none; }

/* Badges */
.ms-badge { display: inline-flex; align-items: center; gap: 4px; flex: none; width: fit-content; white-space: nowrap; border-radius: 6px; border: 1px solid transparent; padding: 1px 7px; font-size: 12px; line-height: 16px; font-weight: 500; }
.ms-badge[data-variant=secondary] { background: var(--orca-secondary); color: var(--orca-secondary-foreground); }
.ms-badge[data-variant=default] { background: var(--orca-primary); color: var(--orca-primary-foreground); }
.ms-badge[data-variant=destructive] { background: var(--ms-danger); color: var(--orca-destructive-foreground, #fff); }
.ms-badge[data-variant=outline] { border-color: var(--orca-border); }
.ms-dot { width: 6px; height: 6px; border-radius: 9999px; }

/* Segmented: the options on a sunken track, the chosen one raised on it. Its buttons are ghost
   buttons; the track, not each button, has the edge, so a disabled option is only greyed. */
.ms-seg {
  display: inline-flex; align-items: center; gap: 2px; padding: 2px; min-width: 0; max-width: 100%;
  border-radius: calc(var(--ms-radius) + 2px); background: var(--ms-sunken);
  box-shadow: inset 0 1px 2px color-mix(in srgb, #000 10%, transparent);
}
.ms-seg[data-fill=true] { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); flex: 1; }
.ms-seg > .ms-btn { height: 26px; padding: 0 12px; border: 0; color: var(--ms-muted-text); transition: background-color .15s, color .15s, box-shadow .15s; }
.ms-seg > .ms-btn:hover { color: var(--orca-foreground); background: color-mix(in srgb, var(--orca-foreground) 5%, transparent); }
.ms-seg > .ms-btn[aria-pressed=true] { color: var(--orca-foreground); background: var(--ms-raised); box-shadow: var(--ms-raised-shadow); }
.ms-seg > .ms-btn:disabled { color: var(--orca-muted-foreground); background: transparent; }

/* Form controls */
.ms-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ms-label { font-size: 14px; line-height: 1; font-weight: 500; color: var(--orca-foreground); }
.ms-label-control { font-size: 14px; line-height: 20px; color: var(--orca-foreground); cursor: pointer; }
.ms-field-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ms-field-error { font-size: 12px; line-height: 16px; color: var(--ms-danger-text); }
.ms-field-desc { font-size: 12px; line-height: 16px; color: var(--ms-muted-text); }
.ms-input, .ms-select {
  width: 100%; min-width: 0; height: 32px; padding: 4px 10px; border: 1px solid var(--ms-field-border); border-radius: var(--ms-radius);
  background: var(--ms-field); font-size: 14px; color: var(--orca-foreground); outline: none;
  transition: border-color .12s, box-shadow .12s;
}
.ms-input::placeholder { color: var(--orca-muted-foreground); }
.ms-input:focus-visible, .ms-select:focus-visible { border-color: var(--ms-focus); box-shadow: 0 0 0 1px var(--ms-focus); }
.ms-input[aria-invalid=true], .ms-select[aria-invalid=true] { border-color: var(--ms-danger); }
.ms-input:disabled, .ms-select:disabled { cursor: not-allowed; background-color: var(--orca-muted); color: var(--orca-muted-foreground); border-style: dashed; }
textarea.ms-input { height: auto; resize: vertical; line-height: 20px; padding: 6px 10px; }
.ms-select { appearance: none; padding-right: 28px; cursor: pointer; background-repeat: no-repeat; background-position: right 8px center; background-size: 14px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E"); }
.ms-select option { background: var(--orca-popover); color: var(--orca-popover-foreground); }
.ms-check { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.ms-check input { margin: 3px 0 0; width: 15px; height: 15px; accent-color: var(--ms-brand); flex: none; cursor: pointer; }
.ms-radios { display: flex; flex-direction: column; gap: 8px; }
.ms-radios[data-orientation=horizontal] { flex-direction: row; flex-wrap: wrap; gap: 6px 16px; }
.ms-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; }
.ms-switch { position: relative; flex: none; width: 32px; height: 18px; border-radius: 9999px; border: 1px solid transparent; padding: 0; cursor: pointer; background: var(--ms-field-border); transition: background-color .15s; }
.ms-switch[aria-checked=true] { background: var(--ms-brand); }
.ms-switch::after { content: ''; position: absolute; top: 1px; left: 1px; width: 14px; height: 14px; border-radius: 9999px; background: var(--orca-background); transition: transform .15s; }
.ms-switch[aria-checked=true]::after { transform: translateX(14px); }
.ms-switch:disabled { cursor: not-allowed; background: var(--orca-muted); border: 1px dashed var(--orca-muted-foreground); }
.ms-switch:disabled::after { background: var(--orca-muted-foreground); }
.ms-switch[aria-checked=true]:disabled { background: color-mix(in srgb, var(--ms-brand) 30%, var(--orca-muted)); }
.ms-check input:disabled { cursor: not-allowed; }
.ms-check:has(input:disabled) .ms-label-control { color: var(--orca-muted-foreground); cursor: not-allowed; }
.ms-progress { height: 6px; border-radius: 9999px; background: color-mix(in srgb, var(--ms-brand) 20%, transparent); overflow: hidden; }
.ms-progress > div { height: 100%; background: var(--ms-brand); transition: width .2s; }
.ms-progress[data-indeterminate] > div { width: 30%; animation: ms-slide 1.2s ease-in-out infinite; }
@keyframes ms-slide { from { transform: translateX(-100%); } to { transform: translateX(350%); } }
.ms-spin { animation: ms-rotate 1s linear infinite; }
@keyframes ms-rotate { to { transform: rotate(360deg); } }
.ms-spinner { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; color: var(--ms-muted-text); }
.ms-skeleton { display: flex; flex-direction: column; gap: 8px; }
.ms-skeleton span { display: block; background: var(--orca-muted); animation: ms-pulse 2s ease-in-out infinite; }
.ms-skeleton span[data-shape=text] { height: 12px; border-radius: 4px; }
.ms-skeleton span[data-shape=text][data-last=true] { width: 66%; }
.ms-skeleton span[data-shape=block] { height: 96px; border-radius: var(--ms-radius); }
.ms-skeleton span[data-shape=circle] { width: 32px; height: 32px; border-radius: 9999px; }
@keyframes ms-pulse { 50% { opacity: .5; } }

/* Tabs */
.ms-tabs { display: flex; flex-direction: column; min-width: 0; gap: 12px; }
.ms-tabstrip { display: flex; align-items: flex-start; gap: 4px; border-bottom: 1px solid var(--orca-border); }
.ms-tablist { display: flex; flex-wrap: wrap; flex: 1; min-width: 0; gap: 2px 4px; }
.ms-tabactions { display: flex; align-items: center; gap: 2px; flex: none; height: 32px; }
.ms-tab {
  position: relative; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 8px; margin-bottom: -1px; max-width: 220px;
  border: 0; border-bottom: 2px solid transparent; background: none; cursor: pointer; font-size: 13px; font-weight: 500;
  color: var(--ms-muted-text); border-radius: 4px 4px 0 0;
}
.ms-tab > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ms-tab:hover { color: var(--orca-foreground); }
.ms-tab[aria-selected=true] { color: var(--orca-foreground); }
/* The open tab's underline is the accent's edge, drawn over the strip's own border. */
.ms-tab[aria-selected=true]::after { content: ''; position: absolute; left: 0; right: 0; bottom: -2px; height: 2px; border-radius: 2px; background: var(--ms-brand-edge); }
.ms-tab:disabled { cursor: not-allowed; color: var(--orca-muted-foreground); text-decoration: line-through; }
.ms-tabpanel { display: flex; flex-direction: column; gap: 12px; min-width: 0; }

/* Collapsible */
.ms-coll-trigger { display: flex; align-items: center; justify-content: flex-start; width: 100%; text-align: left; border: 0; background: none; padding: 4px 0; cursor: pointer; font-size: 14px; font-weight: 500; color: var(--orca-foreground); border-radius: 4px; }
.ms-coll-trigger:disabled { cursor: default; color: var(--orca-muted-foreground); }
.ms-coll-trigger .ms-chev { transition: transform .15s; color: var(--orca-muted-foreground); }
.ms-coll-trigger[aria-expanded=true] .ms-chev { transform: rotate(90deg); }
.ms-coll-content { display: flex; flex-direction: column; gap: 12px; padding-top: 8px; min-width: 0; }
/* A collapsible with an icon: a row with the icon in a tile, the chevron at its end. */
.ms-coll-trigger[data-row] { gap: 10px; }
.ms-coll-trigger[data-row] > .ms-stack { flex: 1; }
.ms-coll-trigger[data-row] > .ms-chev { flex: none; }
.ms-coll-tile { flex: none; width: 28px; height: 28px; display: grid; place-items: center; border-radius: var(--ms-radius); color: var(--ms-muted-text); background: var(--ms-sunken); transition: color .15s; }
.ms-coll-tile .ms-icon { width: 15px; height: 15px; }
.ms-coll-trigger[aria-expanded=true] .ms-coll-tile { color: var(--ms-brand); }
/* A settings group: its collapsibles as the rows of one rounded list on the card surface. */
.ms-settings { display: flex; flex-direction: column; min-width: 0; overflow: hidden; border: 1px solid var(--orca-border); border-radius: calc(var(--ms-radius) + 4px); background: var(--ms-surface); }
.ms-settings > * + * { border-top: 1px solid var(--orca-border); }
.ms-settings .ms-coll-trigger { padding: 8px 12px; border-radius: 0; }
.ms-settings .ms-coll-trigger:hover:not(:disabled) { background: var(--ms-hover); }
.ms-settings .ms-coll-trigger:focus-visible { outline-offset: -2px; }
.ms-settings .ms-coll-content { padding: 4px 12px 14px; }

/* Waterfall: one row per step, its time a bar on the shared timeline, the time on the right. */
.ms-waterfall { display: flex; flex-direction: column; gap: 2px; min-width: 0; margin: 0; padding: 0; list-style: none; }
.ms-wf-step { display: grid; grid-template-columns: 16px minmax(0, 1fr) minmax(48px, 28%) auto; align-items: center; column-gap: 8px; min-height: 26px; }
.ms-wf-icon { width: 14px; height: 14px; }
.ms-wf-step[data-status=ok] .ms-wf-icon { color: var(--ms-success); }
.ms-wf-step[data-status=warning] .ms-wf-icon { color: var(--ms-warning); }
.ms-wf-step[data-status=failed] .ms-wf-icon { color: var(--ms-danger); }
.ms-wf-step[data-status=skipped] .ms-wf-icon, .ms-wf-step[data-status=skipped] .ms-wf-title { color: var(--ms-muted-text); }
.ms-wf-text { display: flex; flex-direction: column; min-width: 0; padding: 3px 0; }
.ms-wf-title { font-size: 13px; line-height: 18px; }
.ms-wf-detail { font-size: 12px; line-height: 16px; color: var(--ms-muted-text); overflow-wrap: anywhere; }
.ms-wf-track { position: relative; height: 8px; border-radius: 3px; background: var(--ms-sunken); }
.ms-wf-step[data-status=skipped] .ms-wf-track { background: none; }
.ms-wf-track > i { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: linear-gradient(90deg, var(--ms-brand), var(--ms-info)); }
.ms-wf-step[data-status=warning] .ms-wf-track > i { background: var(--ms-warning); }
.ms-wf-step[data-status=failed] .ms-wf-track > i { background: var(--ms-danger); }
.ms-wf-ms { font-size: 12px; color: var(--ms-muted-text); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }

/* A tab's header: its icon in a tile with the accent's edge, where it works above its title, its
   figures as chips under it, and its own actions on the right. */
.ms-page-header { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.ms-page-tile {
  flex: none; width: 36px; height: 36px; display: grid; place-items: center; margin-top: 2px; color: var(--ms-brand);
  border: 1px solid transparent; border-radius: calc(var(--ms-radius) + 3px);
  background: linear-gradient(var(--ms-sunken), var(--ms-sunken)) padding-box, var(--ms-brand-edge) border-box;
  box-shadow: 0 4px 14px -6px color-mix(in srgb, var(--ms-brand) 45%, transparent);
}
.ms-page-tile .ms-icon { width: 18px; height: 18px; }
.ms-page-heading { flex: 1; display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.ms-page-title { display: flex; min-width: 0; }
.ms-page-place { display: flex; min-width: 0; }
.ms-page-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 5px; min-width: 0; }
.ms-stat {
  display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 9999px; white-space: nowrap;
  border: 1px solid var(--orca-border); background: var(--ms-sunken); font-size: 12px; color: var(--ms-muted-text);
}
.ms-stat b { color: var(--orca-foreground); font-weight: 600; font-variant-numeric: tabular-nums; }
.ms-page-actions { flex: none; display: flex; align-items: center; gap: 2px; }
/* Connected: a filled dot with a soft ring; not connected: a hollow one. */
.ms-status-dot { flex: none; width: 7px; height: 7px; border-radius: 9999px; background: var(--ms-success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ms-success) 20%, transparent); }
.ms-status-dot[data-on=false] { background: transparent; border: 1.5px solid var(--ms-muted-text); box-shadow: none; }

/* Section: a card on its own surface, a faint top highlight and a soft drop under it. Its footer
   sticks to the bottom of the panel while the body scrolls past, on the card's own colour. */
.ms-section {
  display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--orca-border); border-radius: calc(var(--ms-radius) + 4px);
  background: var(--ms-surface);
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--orca-foreground) 4%, transparent), 0 8px 24px -16px color-mix(in srgb, #000 45%, transparent);
}
.ms-section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; padding: 10px 12px 0; }
.ms-section-title { margin: 0; font-size: 12px; line-height: 16px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ms-muted-text); }
.ms-section-count { padding: 0 7px; border-radius: 9999px; font-size: 12px; line-height: 18px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--orca-foreground); background: var(--ms-sunken); }
.ms-section-actions { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.ms-section-body { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 12px; }
.ms-section-body > .ms-tip { margin: 0; }
.ms-section-foot {
  position: sticky; bottom: 0; z-index: 2; padding: 4px 8px; border-top: 1px solid var(--orca-border);
  border-radius: 0 0 calc(var(--ms-radius) + 3px) calc(var(--ms-radius) + 3px); background: var(--ms-surface);
}
/* A button group: one strip on a sunken well, its buttons a size down. */
.ms-btn-group { display: inline-flex; align-items: center; gap: 1px; padding: 2px; border: 1px solid var(--orca-border); border-radius: calc(var(--ms-radius) + 2px); background: var(--ms-sunken); }
.ms-btn-group > .ms-btn { height: 26px; }
.ms-btn-group > .ms-btn[data-icon-only] { width: 26px; }

/* Stat tiles: a label in small capitals, the figure large with its unit small, a detail under it,
   and a trend along the foot in the accent. A tone colours the figure. */
.ms-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 8px; min-width: 0; }
.ms-stat-tile { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 8px 10px; border: 1px solid var(--orca-border); border-radius: calc(var(--ms-radius) + 2px); background: var(--ms-surface); }
.ms-stat-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 14px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ms-muted-text); }
.ms-stat-value { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 18px; line-height: 24px; font-weight: 650; letter-spacing: -.01em; font-variant-numeric: tabular-nums; color: var(--orca-foreground); }
.ms-stat-value small { margin-left: 3px; font-size: 12px; font-weight: 500; letter-spacing: 0; color: var(--ms-muted-text); }
.ms-stat-tile[data-tone=success] .ms-stat-value { color: var(--ms-success-text); }
.ms-stat-tile[data-tone=warning] .ms-stat-value { color: var(--ms-warning-text); }
.ms-stat-tile[data-tone=danger] .ms-stat-value { color: var(--ms-danger-text); }
.ms-stat-detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 16px; color: var(--ms-muted-text); }
.ms-trend { width: 100%; height: 22px; margin-top: 2px; }
.ms-trend polyline { stroke: var(--ms-brand); stroke-width: 1.6; stroke-linejoin: round; stroke-linecap: round; }

/* Meter: parts of a whole in one bar, each in its kind's colour, with a legend of dots. */
.ms-meter-box { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ms-meter { display: flex; height: 8px; overflow: hidden; border-radius: 9999px; background: var(--ms-sunken); }
.ms-meter > span { display: block; height: 100%; min-width: 2px; background: var(--ms-muted-text); }
.ms-meter > span + span { box-shadow: inset 1px 0 0 var(--orca-background); }
.ms-legend { display: flex; flex-wrap: wrap; gap: 2px 12px; margin: 0; padding: 0; list-style: none; font-size: 12px; line-height: 16px; color: var(--ms-muted-text); }
.ms-legend li { display: inline-flex; align-items: center; gap: 5px; }
.ms-legend li::before { content: ''; width: 8px; height: 8px; border-radius: 2px; background: var(--ms-muted-text); }
.ms-meter > [data-kind=string], .ms-legend [data-kind=string]::before { background: var(--ms-syn-string); }
.ms-meter > [data-kind=number], .ms-legend [data-kind=number]::before { background: var(--ms-syn-number); }
.ms-meter > [data-kind=id], .ms-legend [data-kind=id]::before { background: var(--ms-syn-keyword); }
.ms-meter > [data-kind=date], .ms-legend [data-kind=date]::before { background: var(--ms-syn-function); }
.ms-meter > [data-kind=bool], .ms-legend [data-kind=bool]::before { background: var(--ms-syn-property); }
.ms-meter > [data-kind=binary], .ms-legend [data-kind=binary]::before { background: var(--ms-syn-type); }
.ms-meter > [data-kind=array], .ms-legend [data-kind=array]::before { background: var(--ms-brand-violet); }
.ms-meter > [data-kind=object], .ms-legend [data-kind=object]::before { background: var(--ms-brand); }

/* Danger zone: a red edge and a tinted head, one row per action with its button on the right and
   its confirmation under it. */
.ms-danger { display: flex; flex-direction: column; min-width: 0; overflow: hidden; border: 1px solid color-mix(in srgb, var(--ms-danger) 45%, var(--orca-border)); border-radius: calc(var(--ms-radius) + 4px); }
.ms-danger-head {
  display: flex; align-items: center; gap: 6px; padding: 7px 12px; font-size: 11px; line-height: 16px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase;
  color: var(--ms-danger-text); background: var(--ms-danger-bg); border-bottom: 1px solid color-mix(in srgb, var(--ms-danger) 30%, var(--orca-border));
}
.ms-danger-head .ms-icon { width: 14px; height: 14px; }
.ms-danger-item { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 10px 12px; }
.ms-danger-item + .ms-danger-item { border-top: 1px solid var(--orca-border); }
.ms-danger-row { display: flex; align-items: center; gap: 12px; min-width: 0; }
.ms-danger-text { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ms-danger-title { font-size: 13px; font-weight: 600; }
.ms-danger-desc { font-size: 12px; line-height: 16px; color: var(--ms-muted-text); }
.ms-danger-action { flex: none; }

/* Steps: numbered cards on a rail. A step that is on has the accent's edge round its number; one
   that is off is dashed and its operator struck through. The selected card is ringed in the
   accent and holds its editor; the last slot (Add a stage) is dashed. */
.ms-steps { display: flex; flex-direction: column; min-width: 0; margin: 0; padding: 0; list-style: none; }
.ms-steps-empty { padding: 8px 0; font-size: 12px; color: var(--ms-muted-text); }
.ms-step { display: grid; grid-template-columns: 24px minmax(0, 1fr); column-gap: 10px; min-width: 0; }
.ms-step-rail { display: flex; flex-direction: column; align-items: center; padding-top: 6px; }
.ms-step-no {
  flex: none; width: 24px; height: 24px; display: grid; place-items: center; border-radius: 9999px; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;
  color: var(--orca-foreground); background: var(--ms-sunken); border: 1px solid var(--ms-field-border);
}
.ms-step-no .ms-icon { width: 13px; height: 13px; color: var(--ms-muted-text); }
.ms-step[data-on=true]:not(.ms-step-foot) .ms-step-no { border-color: transparent; background: linear-gradient(var(--ms-sunken), var(--ms-sunken)) padding-box, var(--ms-brand-edge) border-box; }
.ms-step[data-error=true]:not(.ms-step-foot) .ms-step-no { border-color: var(--ms-danger); background: var(--ms-danger-bg); color: var(--ms-danger-text); }
.ms-step-line { flex: 1; width: 2px; min-height: 8px; margin: 3px 0; border-radius: 2px; background: var(--orca-border); }
.ms-step-card { min-width: 0; margin-bottom: 8px; border: 1px solid var(--orca-border); border-radius: calc(var(--ms-radius) + 3px); background: var(--ms-surface); }
.ms-step[data-current=true] .ms-step-card { border-color: color-mix(in srgb, var(--ms-brand) 60%, var(--orca-border)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ms-brand) 14%, transparent); }
.ms-step[data-on=false] .ms-step-card { border-style: dashed; }
.ms-step-foot .ms-step-no { border-style: dashed; }
.ms-step-foot .ms-step-card { border-style: dashed; background: transparent; padding: 6px 8px; }
.ms-step-head { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 8px 4px 4px; }
.ms-step-select {
  flex: 1; display: flex; align-items: baseline; gap: 8px; min-width: 0; padding: 4px 6px; border: 0; border-radius: var(--ms-radius);
  background: none; color: inherit; text-align: left; cursor: pointer;
}
.ms-step-select:hover { background: var(--ms-hover); }
.ms-step-title { flex: none; font: 600 12.5px/18px var(--ms-mono); color: var(--ms-syn-keyword); }
.ms-step[data-on=false] .ms-step-title { color: var(--ms-muted-text); text-decoration: line-through; }
.ms-step-summary { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 12px/18px var(--ms-mono); color: var(--ms-muted-text); }
.ms-step-error { display: flex; color: var(--ms-danger); }
.ms-step-error .ms-icon { width: 15px; height: 15px; }
.ms-step-note { padding: 0 12px 6px 14px; font-size: 12px; line-height: 16px; color: var(--ms-muted-text); font-variant-numeric: tabular-nums; }
.ms-step-body { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 10px 12px 12px; border-top: 1px solid var(--orca-border); }

/* Cards, callouts, lists, key-value */
.ms-card { display: flex; flex-direction: column; gap: 12px; min-width: 0; border: 1px solid var(--orca-border); border-radius: calc(var(--ms-radius) + 4px); background: var(--orca-card); color: var(--orca-card-foreground); padding: 14px; }
.ms-card-title { font-size: 14px; font-weight: 600; }
.ms-card-desc { font-size: 12px; color: var(--ms-muted-text); }
/* A callout is told apart by its colour, its tinted background and its icon: an error, a warning
   and a success never look alike at a glance. */
.ms-callout {
  display: flex; flex-direction: column; gap: 4px; min-width: 0; font-size: 14px;
  border-left: 3px solid var(--orca-muted-foreground); border-radius: 0 var(--ms-radius) var(--ms-radius) 0;
  padding: 8px 12px; background: color-mix(in srgb, var(--orca-foreground) 4%, var(--orca-background));
}
.ms-callout-title { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; }
.ms-callout-title .ms-icon { width: 1em; height: 1em; }
.ms-callout[data-tone=neutral] .ms-callout-title { color: var(--ms-muted-text); }
.ms-callout[data-tone=accent] { border-color: var(--ms-info); background: var(--ms-info-bg); }
.ms-callout[data-tone=accent] .ms-callout-title { color: var(--ms-info-text); }
.ms-callout[data-tone=success] { border-color: var(--ms-success); background: var(--ms-success-bg); }
.ms-callout[data-tone=warning] { border-color: var(--ms-warning); background: var(--ms-warning-bg); }
.ms-callout[data-tone=danger] { border-color: var(--ms-danger); background: var(--ms-danger-bg); }
.ms-callout-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; color: var(--orca-foreground); }
.ms-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; min-width: 0; }
.ms-listitem { display: flex; width: 100%; align-items: flex-start; gap: 8px; border-radius: var(--ms-radius); padding: 6px 8px; text-align: left; border: 0; background: none; }
button.ms-listitem { cursor: pointer; } button.ms-listitem:hover { background: var(--ms-hover); }
.ms-listitem[data-current=true] { background: var(--ms-selected); box-shadow: inset 2px 0 0 var(--ms-brand); }
button.ms-listitem[data-current=true]:hover { background: var(--ms-selected-hover); }
.ms-kv { margin: 0; display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr); gap: 6px 12px; font-size: 14px; min-width: 0; }
.ms-kv dt { color: var(--ms-muted-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ms-kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.ms-kv dd[data-code=true] { font-family: var(--ms-mono); font-size: 12px; }
/* Keys: keycaps, joined by + and "or"; and a control's shortcuts as a line of them, each with
   a few words, under it. */
.ms-keys { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.ms-keys-combo { display: inline-flex; align-items: center; gap: 4px; }
.ms-keys-sep { font-size: 11px; color: var(--ms-muted-text); }
.ms-hints { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; min-width: 0; font-size: 12px; line-height: 18px; color: var(--ms-muted-text); }
.ms-hint { display: inline-flex; align-items: center; gap: 6px; }
.ms-hints .ms-kbd { padding: 0 5px; font-size: 10.5px; line-height: 15px; }
/* Tip: how to use what it sits under, as keys and a few words. The first time it shows in a
   panel run it slides in, a light sweeps across it, and its keys press one after the other, so
   the eye goes to it once; after that it sits still until Got it puts it away. */
.ms-tip {
  position: relative; overflow: hidden; display: flex; flex-direction: column; gap: 8px; min-width: 0;
  margin: 8px 12px 4px; padding: 12px 16px; border-radius: calc(var(--ms-radius) + 2px); border: 1px solid transparent;
  background: linear-gradient(var(--ms-tip-bg), var(--ms-tip-bg)) padding-box,
    var(--ms-brand-edge) border-box;
}
.ms-tip-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ms-tip-icon { color: var(--ms-warning); }
.ms-tip-title { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; color: var(--orca-foreground); }
.ms-tip-head .ms-btn { border-radius: 9999px; border-color: color-mix(in srgb, var(--ms-brand-violet) 45%, var(--orca-border)); color: var(--ms-tip-text); }
.ms-tip-head .ms-btn:hover { background: color-mix(in srgb, var(--ms-brand-violet) 16%, var(--orca-background)); }
.ms-tip-lines { margin: 0; display: grid; grid-template-columns: fit-content(45%) minmax(0, 1fr); gap: 8px 20px; align-items: baseline; }
.ms-tip-line { display: contents; }
.ms-tip-line dt { display: flex; }
.ms-tip-line dd { margin: 0; font-size: 12px; line-height: 18px; color: var(--orca-foreground); }
.ms-kbd {
  display: inline-block; font: 600 11px/16px var(--ms-sans); white-space: nowrap; padding: 0 8px; border-radius: 4px;
  color: var(--orca-foreground); background: var(--orca-background);
  border: 1px solid var(--ms-field-border); border-bottom-width: 2px;
}
.ms-tip[data-fresh=true] { animation: ms-tip-in .4s cubic-bezier(.2, .8, .2, 1) both; }
.ms-tip[data-fresh=true]::after {
  content: ''; position: absolute; inset: 0; pointer-events: none; transform: translateX(-110%);
  background: linear-gradient(100deg, transparent 25%, color-mix(in srgb, var(--ms-brand-violet) 22%, transparent) 50%, transparent 75%);
  animation: ms-tip-shine 1.1s .35s ease-in-out both;
}
.ms-tip[data-fresh=true] .ms-tip-icon { animation: ms-tip-glow 1.2s .3s ease-in-out both; }
.ms-tip[data-fresh=true] .ms-kbd { animation: ms-key-press .45s ease-in-out both; animation-delay: calc(.6s + var(--i) * .14s); }
@keyframes ms-tip-in { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes ms-tip-shine { to { transform: translateX(110%); } }
@keyframes ms-tip-glow { 0%, 100% { transform: none; } 30% { transform: scale(1.35) rotate(-12deg); filter: drop-shadow(0 0 6px var(--ms-warning)); } 60% { transform: scale(1.1) rotate(8deg); } }
@keyframes ms-key-press {
  0%, 100% { transform: none; }
  45% { transform: translateY(1px); border-bottom-width: 1px; margin-bottom: 1px; background: color-mix(in srgb, var(--ms-brand-violet) 22%, var(--orca-background)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ms-brand-violet) 25%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
  .ms-tip[data-fresh=true], .ms-tip[data-fresh=true]::after, .ms-tip[data-fresh=true] .ms-tip-icon, .ms-tip[data-fresh=true] .ms-kbd { animation: none; }
  .ms-tip[data-fresh=true]::after { display: none; }
}
.ms-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px; text-align: center; }
/* Its own icon only: the buttons under it keep theirs. */
.ms-empty > .ms-icon { width: 24px; height: 24px; color: var(--orca-muted-foreground); }

/* Table: one scroll area for header and rows, so the header scrolls sideways with its cells and
   rows paint across every column. */
.ms-grid { position: relative; display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--orca-border); border-radius: var(--ms-radius); font-size: 12px; outline: none; overflow: hidden; }
.ms-grid-scroll { overflow: auto; min-height: 0; }
.ms-grid-scroll[data-max-height=sm] { max-height: 16rem; } .ms-grid-scroll[data-max-height=md] { max-height: 24rem; } .ms-grid-scroll[data-max-height=lg] { max-height: 32rem; }
.ms-grid-inner { position: relative; min-width: 100%; }
.ms-grid-head { position: sticky; top: 0; z-index: 1; display: grid; border-bottom: 1px solid var(--orca-border); background: color-mix(in srgb, var(--orca-muted) 92%, var(--orca-background)); }
.ms-grid-th { display: flex; align-items: center; height: 32px; min-width: 0; padding: 0 8px; font-size: 12px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ms-muted-text); }
.ms-grid-th button { display: flex; align-items: center; gap: 4px; min-width: 0; border: 0; background: none; padding: 0; cursor: pointer; font: inherit; letter-spacing: inherit; text-transform: inherit; color: inherit; }
.ms-grid-th button:hover { color: var(--orca-foreground); }
.ms-grid-th .ms-icon { width: 12px; height: 12px; }
[data-cell-align=center] { justify-content: center; } [data-cell-align=end] { justify-content: flex-end; font-variant-numeric: tabular-nums; }
.ms-grid-row { position: absolute; left: 0; right: 0; display: grid; align-items: center; height: 32px; cursor: default; border-bottom: 1px solid color-mix(in srgb, var(--orca-border) 60%, transparent); }
.ms-grid:focus-visible { border-color: var(--ms-focus); }
.ms-grid-row:hover { background: var(--ms-hover); }
.ms-grid-row[data-current=true] { background: var(--ms-selected); box-shadow: inset 2px 0 0 var(--ms-brand); }
.ms-grid-row[data-current=true]:hover { background: var(--ms-selected-hover); }
/* The keyboard's row, or its cell when it is on one. */
.ms-grid:focus-visible .ms-grid-row[data-active=true]:not(:has([data-active-cell=true])) { box-shadow: inset 0 0 0 2px var(--ms-focus); }
.ms-grid-row[aria-disabled=true] { color: var(--orca-muted-foreground); cursor: not-allowed; }
.ms-grid-td { display: flex; align-items: center; min-width: 0; padding: 0 8px; }
.ms-grid-td .ms-icon { width: 16px; height: 16px; }
.ms-grid-empty { padding: 12px 8px; text-align: center; color: var(--ms-muted-text); }
.ms-grid-loading { position: absolute; left: 0; right: 0; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 8px; color: var(--ms-muted-text); }

/* Values, coloured by kind with the syntax colours (5:1 on the panel's surfaces, 4.5:1 under the
   mouse). A selected row, or the cell its menu is open on, draws them in its text colour: on the
   accent's tint some fall under 4.5:1. */
.ms-value[data-kind=string] { color: var(--ms-syn-string); }
.ms-value[data-kind=number] { color: var(--ms-syn-number); font-variant-numeric: tabular-nums; }
.ms-value[data-kind=id] { color: var(--ms-syn-keyword); font-family: var(--ms-mono); font-size: 11.5px; }
.ms-value[data-kind=date] { color: var(--ms-syn-function); font-variant-numeric: tabular-nums; }
.ms-value[data-kind=bool] { color: var(--ms-syn-property); }
.ms-value[data-kind=binary] { color: var(--ms-syn-type); }
.ms-value[data-kind=null] { color: var(--ms-muted-text); font-style: italic; }
.ms-value[data-kind=array], .ms-value[data-kind=object] { color: var(--ms-muted-text); }
.ms-grid-row[data-current=true] .ms-value:not([data-kind=null]):not([data-kind=array]):not([data-kind=object]),
.ms-grid-td[data-menu-cell=true] .ms-value:not([data-kind=null]):not([data-kind=array]):not([data-kind=object]),
.ms-treeitem[data-current=true] .ms-value:not([data-kind=null]):not([data-kind=array]):not([data-kind=object]) { color: var(--orca-foreground); }
/* Cut from the start: the overflow of a right-to-left span is on its left. */
.ms-truncate-start { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
/* A table's sub-documents and arrays, as chips, apart from the values beside them. */
.ms-grid-td .ms-value[data-kind=array], .ms-grid-td .ms-value[data-kind=object] {
  flex: none; max-width: 100%; padding: 0 6px; line-height: 18px; border-radius: 4px; border: 1px solid var(--orca-border); background: var(--ms-sunken);
}
/* A field's type at the end of its tree row: a dot in its value's colour, the name in muted text. */
.ms-type-tag { flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: 5px; padding: 0 6px; font-size: 11px; line-height: 18px; border-radius: 4px; color: var(--ms-muted-text); background: var(--ms-sunken); white-space: nowrap; }
.ms-type-tag::before { content: ''; width: 6px; height: 6px; border-radius: 9999px; background: var(--ms-muted-text); }
.ms-type-tag[data-kind=string]::before { background: var(--ms-syn-string); } .ms-type-tag[data-kind=number]::before { background: var(--ms-syn-number); }
.ms-type-tag[data-kind=id]::before { background: var(--ms-syn-keyword); } .ms-type-tag[data-kind=date]::before { background: var(--ms-syn-function); }
.ms-type-tag[data-kind=bool]::before { background: var(--ms-syn-property); } .ms-type-tag[data-kind=binary]::before { background: var(--ms-syn-type); }
.ms-tree-name { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.ms-tree-name + .ms-value { flex: 1; min-width: 0; margin-left: 4px; font-family: var(--ms-mono); font-size: 12px; }

/* Tree */
.ms-tree { display: flex; flex-direction: column; min-width: 0; overflow-y: auto; font-size: 14px; }
.ms-tree[data-max-height=sm] { max-height: 16rem; } .ms-tree[data-max-height=md] { max-height: 24rem; } .ms-tree[data-max-height=lg] { max-height: 32rem; }
.ms-treeitem { display: flex; align-items: center; gap: 4px; height: 28px; min-width: 0; padding-right: 8px; border-radius: var(--ms-radius); cursor: pointer; outline: none; flex: none; }
.ms-treeitem:hover { background: var(--ms-hover); }
.ms-treeitem[data-current=true] { background: var(--ms-selected); box-shadow: inset 2px 0 0 var(--ms-brand); }
.ms-treeitem[data-current=true]:hover { background: var(--ms-selected-hover); }
.ms-treeitem:focus-visible { box-shadow: inset 0 0 0 2px var(--ms-focus); }
.ms-treeitem[aria-disabled=true] { cursor: not-allowed; color: var(--orca-muted-foreground); }
.ms-tree-twisty { display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; flex: none; color: var(--orca-muted-foreground); }
.ms-tree-twisty .ms-icon { transition: transform .15s; }
.ms-tree-twisty[data-expanded=true] .ms-icon { transform: rotate(90deg); }
.ms-treeitem > .ms-icon { color: var(--orca-muted-foreground); }
/* A row's marks: its status dot in the icon's place, its icon coloured by kind, tags after its
   label, and its description on the right, in figures that line up. */
.ms-tree-status { display: flex; align-items: center; justify-content: center; width: 16px; flex: none; }
.ms-treeitem > .ms-icon.ms-tone-accent { color: var(--ms-brand); } .ms-treeitem > .ms-icon.ms-tone-blue { color: var(--ms-syn-function); }
.ms-treeitem > .ms-icon.ms-tone-violet { color: var(--ms-syn-keyword); } .ms-treeitem > .ms-icon.ms-tone-amber { color: var(--ms-syn-type); }
.ms-treeitem > .ms-icon.ms-tone-orange { color: var(--ms-syn-number); } .ms-treeitem > .ms-icon.ms-tone-pink { color: var(--ms-brand-violet); }
.ms-tree-tag {
  flex: none; padding: 0 5px; border-radius: 4px; font-size: 10px; line-height: 16px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; white-space: nowrap;
  color: var(--ms-muted-text); background: var(--ms-sunken);
}
.ms-tree-tag[data-tone=success] { color: var(--ms-success-text); background: var(--ms-success-bg); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ms-success) 35%, transparent); }
.ms-tree-tag[data-tone=warning] { color: var(--ms-warning-text); background: var(--ms-warning-bg); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ms-warning) 35%, transparent); }
.ms-tree-tag[data-tone=danger] { color: var(--ms-danger-text); background: var(--ms-danger-bg); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ms-danger) 35%, transparent); }
.ms-tree-desc { margin-left: auto; padding-left: 8px; font-size: 12px; color: var(--ms-muted-text); font-variant-numeric: tabular-nums; }
/* A heading row (a group): small capitals in muted text, apart from the rows above it. */
.ms-treeitem[data-heading=true] { margin-top: 6px; font-size: 11px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: var(--ms-muted-text); }
.ms-treeitem[data-heading=true]:first-child { margin-top: 0; }
.ms-treeitem[data-heading=true] > .ms-icon { width: 14px; height: 14px; }
.ms-tree-loading { display: flex; align-items: center; gap: 8px; height: 28px; font-size: 12px; color: var(--ms-muted-text); flex: none; }

/* Code */
.ms-codeview { margin: 0; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ms-codeview figcaption { font-family: var(--ms-mono); font-size: 12px; color: var(--ms-muted-text); display: flex; align-items: center; gap: 8px; }
.ms-codeview figcaption .ms-fold-actions { margin-left: auto; display: inline-flex; flex: none; gap: 2px; }
.ms-codeview figcaption button { white-space: nowrap; border: 0; background: none; color: var(--ms-muted-text); cursor: pointer; font: inherit; padding: 0 4px; border-radius: 4px; }
.ms-codeview figcaption button:hover { color: var(--orca-foreground); background: var(--ms-hover); }
.ms-codeview figcaption button:focus-visible { outline: 2px solid var(--ms-focus); outline-offset: -1px; }
.ms-cm { min-width: 0; border: 1px solid var(--orca-border); border-radius: var(--ms-radius); overflow: hidden; background: var(--orca-muted); }
.ms-cm[data-max-height=sm] .cm-scroller { max-height: 16rem; } .ms-cm[data-max-height=md] .cm-scroller { max-height: 24rem; } .ms-cm[data-max-height=lg] .cm-scroller { max-height: 32rem; }
.ms-cm .cm-editor { font-size: 12px; }
.ms-cm .cm-editor.cm-focused { outline: none; }
.ms-codeinput { border: 1px solid var(--ms-field-border); border-radius: var(--ms-radius); background: var(--ms-field); transition: border-color .12s, box-shadow .12s; }
.ms-codeinput:focus-within { border-color: var(--ms-focus); box-shadow: 0 0 0 1px var(--ms-focus); }
.ms-codeinput[aria-invalid=true] { border-color: var(--ms-danger); }
.ms-codeinput .cm-editor { font-size: 13px; background: transparent; }
.ms-codeinput .cm-editor.cm-focused { outline: none; }
.ms-codeinput .cm-content { padding: 5px 0; }
.ms-codeinput .cm-line { padding: 0 9px; }
.ms-codeinput .cm-placeholder { color: var(--orca-muted-foreground); }
.ms-codeinput .cm-scroller { min-height: var(--ms-min-h); max-height: var(--ms-max-h); overflow-y: auto; line-height: 20px; }
.ms-codeinput, .ms-cm { --ms-font: var(--ms-mono); --ms-line-height: 20px; }
.ms-cm { --ms-font-size: 12px; } .ms-codeinput { --ms-font-size: 13px; }
.ms-cm .cm-editor, .ms-cm .cm-gutters { background: var(--orca-muted) !important; }
.ms-codeinput .cm-editor, .ms-codeinput .cm-gutters { background: transparent !important; }
.ms-cm .cm-content { padding: 8px 0; }
.ms-cm .cm-gutters { border-right: 1px solid var(--orca-border) !important; }
.ms-codeinput .cm-gutters { border-right: 1px solid var(--orca-border) !important; }
.ms-cm .cm-foldGutter .cm-gutterElement, .ms-codeinput .cm-foldGutter .cm-gutterElement { cursor: pointer; padding: 0 4px; color: var(--orca-muted-foreground); }
.ms-cm .cm-foldGutter .cm-gutterElement:hover, .ms-codeinput .cm-foldGutter .cm-gutterElement:hover { color: var(--orca-foreground); }
.ms-cm .cm-foldPlaceholder, .ms-codeinput .cm-foldPlaceholder { cursor: pointer; padding: 0 4px; border-radius: 4px; border: 1px solid var(--orca-border); background: var(--orca-background); color: var(--orca-foreground); font-family: var(--ms-sans); font-size: 12px; }
.ms-cm .cm-foldPlaceholder:hover, .ms-codeinput .cm-foldPlaceholder:hover { border-color: var(--orca-ring); }
.cm-tooltip.cm-tooltip-autocomplete > ul { font-family: var(--ms-mono); font-size: 12px; max-height: 16em; }
.cm-tooltip.cm-tooltip-autocomplete > ul > li { padding: 2px 8px; }
.cm-tooltip-lint { font-size: 12px; padding: 0; }

/* Right-click menu (menu.tsx), drawn like Orca's own context menus */
.ms-menu {
  position: fixed; z-index: 50; min-width: 180px; max-width: min(320px, calc(100vw - 8px)); max-height: calc(100vh - 8px); overflow-y: auto;
  padding: 4px; border: 1px solid var(--orca-border); border-radius: var(--ms-radius); outline: none;
  background: var(--orca-popover, var(--orca-card)); color: var(--orca-popover-foreground, var(--orca-foreground));
  box-shadow: 0 4px 16px color-mix(in srgb, #000 18%, transparent); font-size: 13px;
}
.ms-menu-item { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; border-radius: calc(var(--ms-radius) - 2px); cursor: default; outline: none; user-select: none; }
.ms-menu-item .ms-icon { width: 14px; height: 14px; color: var(--orca-muted-foreground); }
.ms-menu-item[data-active] { background: var(--ms-hover); }
.ms-menu-item[data-danger] { color: var(--ms-danger-text); }
.ms-menu-item[data-danger] .ms-icon { color: currentColor; }
.ms-menu-item[aria-disabled=true] { color: var(--orca-muted-foreground); }
.ms-menu-sep { height: 1px; margin: 4px -4px; background: var(--orca-border); }
.ms-grid-td[data-menu-cell=true] { background: var(--ms-selected); box-shadow: inset 0 0 0 1px var(--ms-brand); }
.ms-grid:focus-visible .ms-grid-td[data-active-cell=true] { box-shadow: inset 0 0 0 2px var(--ms-focus); }
`
