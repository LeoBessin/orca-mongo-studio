// Colour contrast of the panel's and the Mongo Shell editor's own colours, against Orca's default
// light and dark themes (the values of Orca 1.4.311's renderer). WCAG AA asks 4.5:1 for normal
// text. The theme's own pairs (text and muted text on its background and muted grey) are Orca's
// to keep, and it checks them; these are the colours Mongo Studio picks itself.
import { ACTIVE_LINE_PCT, SYNTAX } from '../editor/style'
import { MUTED_TEXT_PCT, STATUS, STATUS_TEXT_PCT, STATUS_TINT_PCT } from './style'
import { assert, describe, test } from './testing'

type Theme = { background: string; foreground: string; card: string; muted: string; mutedForeground: string; primary: string; ring: string; destructive: string }

const ORCA: Record<'light' | 'dark', Theme> = {
  light: { background: '#ffffff', foreground: '#0a0a0a', card: '#ffffff', muted: '#f5f5f5', mutedForeground: '#696969', primary: '#171717', ring: '#a1a1a1', destructive: '#e40014' },
  dark: { background: '#0a0a0a', foreground: '#f0f0f0', card: '#171717', muted: '#262626', mutedForeground: '#acacac', primary: '#e5e5e5', ring: '#737373', destructive: '#ff6568' }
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

/** Every surface code is drawn on: the editor and the results pane, the panel's code views
 *  and fields, and each of them under the cursor's line. */
function codeSurfaces(t: Theme): Record<string, string> {
  const base = { background: t.background, card: t.card, muted: t.muted }
  const under = Object.fromEntries(Object.entries(base).map(([k, v]) => [`${k} under the active line`, mix(t.foreground, ACTIVE_LINE_PCT, v)]))
  return { ...base, ...under }
}

describe('colour contrast', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`every syntax colour reaches 4.5:1 on every code surface, ${scheme}`, () => {
      const t = ORCA[scheme]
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

    test(`the syntax colours stay apart from each other and from plain text, ${scheme}`, () => {
      const colours = [...Object.values(SYNTAX[scheme]), ORCA[scheme].foreground]
      assert.equal(new Set(colours).size, colours.length)
    })

    test(`status text reaches 4.5:1 on the panel's surfaces and on its own tint, ${scheme}`, () => {
      const t = ORCA[scheme]
      const failures: string[] = []
      for (const [status, colour] of Object.entries({ ...STATUS[scheme], danger: t.destructive })) {
        const text = mix(colour, STATUS_TEXT_PCT, t.foreground)
        const surfaces = { background: t.background, card: t.card, muted: t.muted, tint: mix(colour, STATUS_TINT_PCT, t.background) }
        for (const [surface, bg] of Object.entries(surfaces)) {
          const ratio = contrast(text, bg)
          if (ratio < 4.5) failures.push(`${status} text ${text} on ${surface} ${bg}: ${ratio.toFixed(2)}`)
        }
        // An edge or a dot in the colour itself is a graphic: 3:1.
        if (contrast(colour, t.background) < 3) failures.push(`${status} ${colour} on the background`)
      }
      assert.deepEqual(failures, [])
    })

    test(`hover, selected and focus are told apart, ${scheme}`, () => {
      const t = ORCA[scheme]
      const hover = mix(t.foreground, 7, t.background)
      const selected = mix(t.primary, 14, t.background)
      const focus = mix(t.ring, 55, t.foreground)
      assert.ok(contrast(hover, t.background) > 1.08, 'hover shows')
      assert.ok(contrast(selected, hover) > 1.08, 'selected is not hover')
      assert.ok(contrast(t.primary, selected) >= 3, "selected's edge shows on it")
      assert.ok(contrast(focus, t.background) >= 3 && contrast(focus, selected) >= 3, 'the focus ring shows (3:1), on a selected row too')
      assert.ok(contrast(t.foreground, mix(t.primary, 20, t.background)) >= 4.5, 'text stays readable on a selected row under the mouse')
    })

    test(`secondary text reaches 4.5:1 wherever it is drawn, and disabled controls stay readable, ${scheme}`, () => {
      const t = ORCA[scheme]
      const muted = mix(t.mutedForeground, MUTED_TEXT_PCT, t.foreground)
      const surfaces: Record<string, string> = {
        background: t.background,
        card: t.card,
        muted: t.muted,
        hover: mix(t.foreground, 7, t.background),
        selected: mix(t.primary, 14, t.background),
        'selected under the mouse': mix(t.primary, 20, t.background),
        'neutral callout': mix(t.foreground, 4, t.background)
      }
      for (const [status, colour] of Object.entries({ ...STATUS[scheme], danger: t.destructive })) surfaces[`${status} tint`] = mix(colour, STATUS_TINT_PCT, t.background)
      const failures = Object.entries(surfaces)
        .filter(([, bg]) => contrast(muted, bg) < 4.5)
        .map(([surface, bg]) => `${muted} on ${surface} ${bg}: ${contrast(muted, bg).toFixed(2)}`)
      assert.deepEqual(failures, [])
      assert.ok(contrast(t.mutedForeground, t.muted) >= 4.5, 'a disabled control: muted text on the muted grey')
    })
  }
})
