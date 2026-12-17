// Colour contrast of the panel's and the Mongo Shell editor's own colours, against Orca's default
// light and dark themes (the values of Orca 1.4.311's renderer). WCAG AA asks 4.5:1 for normal
// text. The theme's own pairs (text and muted text on its background and muted grey) are Orca's
// to keep, and it checks them; these are the colours Mongo Studio picks itself.
import { ACTIVE_LINE_PCT, BRAND, SYNTAX } from '../editor/style'
import {
  FIELD_BORDER_PCT, FIELD_FILL_PCT, MUTED_TEXT_PCT, RAISED_DARK_PCT, SELECTED_HOVER_PCT, SELECTED_PCT, STATUS, STATUS_TEXT_PCT, STATUS_TINT_PCT, SUNKEN_PCT, SURFACE_PCT
} from './style'
import { assert, describe, test } from './testing'

type Theme = { background: string; foreground: string; card: string; muted: string; mutedForeground: string; primary: string; ring: string; destructive: string }

const ORCA: Record<'light' | 'dark' | 'midnight', Theme> = {
  light: { background: '#ffffff', foreground: '#0a0a0a', card: '#ffffff', muted: '#f5f5f5', mutedForeground: '#696969', primary: '#171717', ring: '#a1a1a1', destructive: '#e40014' },
  dark: { background: '#0a0a0a', foreground: '#f0f0f0', card: '#171717', muted: '#262626', mutedForeground: '#acacac', primary: '#e5e5e5', ring: '#737373', destructive: '#ff6568' },
  // Orca's Midnight theme (stablyai.orca-midnight-theme 2.1.1): a card within a shade of the
  // background, and an --input that is a fill rather than an edge.
  midnight: { background: '#101216', foreground: '#e8eaf0', card: '#161920', muted: '#20242c', mutedForeground: '#a7adbb', primary: '#e8eaf0', ring: '#9ca7bd', destructive: '#ff6568' }
}

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** `pct` percent of `a` over `b`, as `color-mix(in srgb, a pct%, b)` paints it. */
function mix(a: string, pct: number, b: string): string {
  const x = channels(a)
  const y = channels(b)
  return `#${x.map((c, i) => Math.round((c * pct + y[i]! * (100 - pct)) / 100).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** Every surface code is drawn on: the editor and its Output pane, the panel's code views and
 *  fields, and each of them under the cursor's line. */
function codeSurfaces(t: Theme): Record<string, string> {
  const base = { background: t.background, card: t.card, muted: t.muted, field: mix(t.foreground, FIELD_FILL_PCT, t.background) }
  const under = Object.fromEntries(Object.entries(base).map(([k, v]) => [`${k} under the active line`, mix(t.foreground, ACTIVE_LINE_PCT, v)]))
  return { ...base, ...under }
}

describe('colour contrast', () => {
  for (const theme of ['light', 'dark', 'midnight'] as const) {
    const scheme = theme === 'light' ? 'light' : 'dark'
    test(`every syntax colour reaches 4.5:1 on every code surface, ${theme}`, () => {
      const t = ORCA[theme]
      const failures: string[] = []
      for (const [token, colour] of Object.entries(SYNTAX[scheme])) {
        for (const [surface, bg] of Object.entries(codeSurfaces(t))) {
          const ratio = contrast(colour, bg)
          const need = surface.includes('active line') ? 4.5 : 5
          if (ratio < need) failures.push(`${token} ${colour} on ${surface} ${bg}: ${ratio.toFixed(2)}`)
        }
      }
      assert.deepEqual(failures, [])
    })

    test(`values coloured by kind read in a table or tree row, under the mouse too; a type tag's dot shows, ${theme}`, () => {
      const t = ORCA[theme]
      const failures: string[] = []
      const surface = mix(t.foreground, SURFACE_PCT, t.background)
      const rows = {
        background: t.background,
        card: t.card,
        'a section': surface,
        hover: mix(t.foreground, 7, t.background),
        'hover on a card': mix(t.foreground, 7, t.card),
        'hover in a section': mix(t.foreground, 7, surface)
      }
      // A selected row draws its values in the text colour (style.ts), so only its dot is checked there.
      const dots = { tag: mix(t.foreground, SUNKEN_PCT, t.background), 'tag on a selected row': mix(BRAND[scheme].teal, SELECTED_HOVER_PCT, t.background) }
      for (const [token, colour] of Object.entries(SYNTAX[scheme])) {
        for (const [surface, bg] of Object.entries(rows)) if (contrast(colour, bg) < 4.5) failures.push(`${token} ${colour} on ${surface} ${bg}: ${contrast(colour, bg).toFixed(2)}`)
        for (const [surface, bg] of Object.entries(dots)) if (contrast(colour, bg) < 3) failures.push(`${token} dot on ${surface} ${bg}: ${contrast(colour, bg).toFixed(2)}`)
      }
      assert.deepEqual(failures, [])
    })

    test(`the syntax colours stay apart from each other and from plain text, ${theme}`, () => {
      const colours = [...Object.values(SYNTAX[scheme]), ORCA[theme].foreground]
      assert.equal(new Set(colours).size, colours.length)
    })

    test(`status text reaches 4.5:1 on the panel's surfaces and on its own tint, ${theme}`, () => {
      const t = ORCA[theme]
      const failures: string[] = []
      for (const [status, colour] of Object.entries({ ...STATUS[scheme], danger: t.destructive })) {
        const text = mix(colour, STATUS_TEXT_PCT, t.foreground)
        const surfaces = { background: t.background, card: t.card, muted: t.muted, 'a section or a stat tile': mix(t.foreground, SURFACE_PCT, t.background), tint: mix(colour, STATUS_TINT_PCT, t.background) }
        for (const [surface, bg] of Object.entries(surfaces)) {
          const ratio = contrast(text, bg)
          if (ratio < 4.5) failures.push(`${status} text ${text} on ${surface} ${bg}: ${ratio.toFixed(2)}`)
        }
        // An edge or a dot in the colour itself is a graphic: 3:1.
        if (contrast(colour, t.background) < 3) failures.push(`${status} ${colour} on the background`)
      }
      assert.deepEqual(failures, [])
    })

    test(`hover, selected and focus are told apart, ${theme}`, () => {
      const t = ORCA[theme]
      const brand = BRAND[scheme].teal
      const hover = mix(t.foreground, 7, t.background)
      const selected = mix(brand, SELECTED_PCT, t.background)
      const focus = mix(t.ring, 55, t.foreground)
      assert.ok(contrast(hover, t.background) > 1.08, 'hover shows')
      assert.ok(contrast(selected, hover) > 1.12, `selected is not hover: ${contrast(selected, hover).toFixed(2)}`)
      assert.ok(contrast(focus, t.background) >= 3 && contrast(focus, selected) >= 3, 'the focus ring shows (3:1), on a selected row too')
      assert.ok(contrast(t.foreground, mix(brand, SELECTED_HOVER_PCT, t.background)) >= 4.5, 'text stays readable on a selected row under the mouse')
      assert.ok(contrast(brand, selected) >= 3, `a selected row's accent edge shows on it: ${contrast(brand, selected).toFixed(2)}`)
    })

    test(`the accent's fill, its text and its edges read, ${theme}`, () => {
      const t = ORCA[theme]
      const { teal, violet, on } = BRAND[scheme]
      const failures: string[] = []
      for (const [what, fg, bg, need] of [
        ['a main button\'s label', on, teal, 4.5],
        ['a main button\'s label under the mouse', on, mix(teal, 85, t.foreground), 4.5],
        ['the accent (an underline, a switch, a row\'s edge) on the background', teal, t.background, 3],
        ['the accent on a card', teal, t.card, 3],
        ['a switch\'s knob on the accent', t.background, teal, 3],
        ['violet, in the accent\'s edge', violet, t.background, 3],
        ['a header tile\'s icon on its well', teal, mix(t.foreground, SUNKEN_PCT, t.background), 3],
        ['a connected dot', STATUS[scheme].success, t.background, 3],
        // A tree icon coloured by kind (the syntax colours and the accent), on a selected row too.
        ...[...Object.values(SYNTAX[scheme]), teal, violet].map((c) => ['a tree icon on a selected row', c, mix(teal, SELECTED_HOVER_PCT, t.background), 3] as const)
      ] as const) {
        if (contrast(fg, bg) < need) failures.push(`${what} ${fg} on ${bg}: ${contrast(fg, bg).toFixed(2)}`)
      }
      assert.deepEqual(failures, [])
    })

    test(`a segmented control's chosen option stands out from its track, and both read, ${theme}`, () => {
      const t = ORCA[theme]
      const sunken = mix(t.foreground, SUNKEN_PCT, t.background)
      const raised = theme === 'light' ? t.background : mix(t.foreground, RAISED_DARK_PCT, t.background)
      const muted = mix(t.mutedForeground, MUTED_TEXT_PCT, t.foreground)
      assert.ok(contrast(sunken, t.background) > 1.08, `the track shows: ${contrast(sunken, t.background).toFixed(2)}`)
      assert.ok(contrast(raised, sunken) > 1.1, `the chosen option is raised off the track: ${contrast(raised, sunken).toFixed(2)}`)
      assert.ok(contrast(t.foreground, raised) >= 4.5, 'the chosen label')
      assert.ok(contrast(muted, sunken) >= 4.5, `the other labels: ${contrast(muted, sunken).toFixed(2)}`)
    })

    test(`secondary text reaches 4.5:1 wherever it is drawn, and disabled controls stay readable, ${theme}`, () => {
      const t = ORCA[theme]
      const muted = mix(t.mutedForeground, MUTED_TEXT_PCT, t.foreground)
      const surfaces: Record<string, string> = {
        background: t.background,
        card: t.card,
        muted: t.muted,
        hover: mix(t.foreground, 7, t.background),
        selected: mix(BRAND[scheme].teal, SELECTED_PCT, t.background),
        field: mix(t.foreground, FIELD_FILL_PCT, t.background),
        'selected under the mouse': mix(BRAND[scheme].teal, SELECTED_HOVER_PCT, t.background),
        sunken: mix(t.foreground, SUNKEN_PCT, t.background),
        section: mix(t.foreground, SURFACE_PCT, t.background),
        'hover in a section': mix(t.foreground, 7, mix(t.foreground, SURFACE_PCT, t.background)),
        'neutral callout': mix(t.foreground, 4, t.background)
      }
      for (const [status, colour] of Object.entries({ ...STATUS[scheme], danger: t.destructive })) surfaces[`${status} tint`] = mix(colour, STATUS_TINT_PCT, t.background)
      const failures = Object.entries(surfaces)
        .filter(([, bg]) => contrast(muted, bg) < 4.5)
        .map(([surface, bg]) => `${muted} on ${surface} ${bg}: ${contrast(muted, bg).toFixed(2)}`)
      assert.deepEqual(failures, [])
      assert.ok(contrast(t.mutedForeground, t.muted) >= 4.5, 'a disabled control: muted text on the muted grey')
    })

    test(`a tip's text, its Got it and its edge read on it, ${theme}`, () => {
      const t = ORCA[theme]
      const bg = mix(t.foreground, 3, t.background)
      const tip = BRAND[scheme]
      const failures: string[] = []
      for (const [what, colour, need] of [
        ['text', t.foreground, 4.5],
        ['key separators', mix(t.mutedForeground, MUTED_TEXT_PCT, t.foreground), 4.5],
        ['Got it', mix(tip.violet, STATUS_TEXT_PCT, t.foreground), 4.5],
        ['the lightbulb', STATUS[scheme].warning, 3],
        ['the edge, blue', STATUS[scheme].info, 3],
        ['the edge, violet', tip.violet, 3],
        ['the edge, teal', tip.teal, 3]
      ] as const) {
        if (contrast(colour, bg) < need) failures.push(`${what} ${colour}: ${contrast(colour, bg).toFixed(2)}`)
      }
      assert.deepEqual(failures, [])
    })

    test(`fields and the shell's toolbar and Output pane stand apart from the background, ${theme}`, () => {
      const t = ORCA[theme]
      const edge = mix(t.mutedForeground, FIELD_BORDER_PCT, t.background)
      assert.ok(contrast(edge, t.background) >= 1.8, `a field's edge shows: ${contrast(edge, t.background).toFixed(2)}`)
      assert.ok(contrast(edge, mix(t.foreground, FIELD_FILL_PCT, t.background)) >= 1.6, 'on its own fill too')
      assert.ok(contrast(t.muted, t.background) >= 1.08, `the Output pane against the code: ${contrast(t.muted, t.background).toFixed(2)}`)
    })
  }
})
