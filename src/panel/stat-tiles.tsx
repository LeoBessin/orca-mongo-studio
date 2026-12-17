// The worker's statistics (label and value, already formatted) as stat tiles where the value is a
// figure: `20,000`, `9.6 MB`, `~3,000 docs`. Longer values (`10 MB of 1 GB used`, `on _id`) stay
// in a list under the tiles, where they read as sentences.
import type { DetailItem } from '../protocol'
import { Box, KeyValue, StatGrid, type KeyValueItem, type StatTile, type UiNode } from '../ui'

/** A number, then at most one short word: its unit. */
const FIGURE = /^(~?\d[\d.,]*)(?:\s+(\S{1,5}))?$/

export function statTiles<T extends DetailItem | KeyValueItem>(items: readonly T[]): { tiles: StatTile[]; rest: T[] } {
  const tiles: StatTile[] = []
  const rest: T[] = []
  for (const i of items) {
    const text = typeof i.value === 'number' ? i.value.toLocaleString('en-US') : typeof i.value === 'string' ? i.value : ''
    const m = FIGURE.exec(text)
    if (!m || i.code) {
      rest.push(i)
      continue
    }
    const tone = i.tone === 'success' || i.tone === 'warning' || i.tone === 'danger' ? i.tone : undefined
    tiles.push({ label: i.label, value: m[1]!, ...(m[2] ? { unit: m[2] } : {}), ...(tone ? { tone } : {}) })
  }
  return { tiles, rest }
}

/** The figures as tiles, anything longer as a list under them. */
export function Statistics({ items }: { items: readonly DetailItem[] }): UiNode {
  const { tiles, rest } = statTiles(items)
  return (
    <Box gap="sm">
      {tiles.length ? <StatGrid label="Statistics" items={tiles} /> : null}
      {rest.length ? <KeyValue label={tiles.length ? 'More statistics' : 'Statistics'} items={rest} /> : null}
    </Box>
  )
}
