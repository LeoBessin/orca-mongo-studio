// How documents are shown as code: a page of them as one array, and long strings shortened for
// display (the panel offers them whole on demand, long-values-view.tsx).
import { setOwn } from './ejson-view'

/** Indents every line after the first, to place a document's code inside an array. */
function indent(text: string, by: string): string {
  return text.replace(/\n/g, `\n${by}`)
}

/** Documents as one array, laid out like `JSON.stringify(docs, null, 2)` or the
 *  shell's own printing: one document per item, indented by two spaces. */
export function arrayText(texts: readonly string[]): string {
  if (!texts.length) return '[]'
  return `[\n${texts.map((t) => `  ${indent(t, '  ')}`).join(',\n')}\n]`
}

/** The longest string shown whole in a code view, and how much of a longer one is kept. */
export const LONG_STRING = 300
const KEEP = 120

/** A copy of the value for display, each string past LONG_STRING characters cut to its start
 *  followed by how much was left out, inside the string so the code stays valid. One long line
 *  (a base64 polyline, an encoded blob) would otherwise run thousands of characters wide.
 *  `count` is how many strings were shortened. */
export function shortenLongStrings<T>(v: T): { value: T; count: number } {
  let count = 0
  const walk = (x: unknown): unknown => {
    if (typeof x === 'string') {
      if (x.length <= LONG_STRING) return x
      // Counted in characters, not UTF-16 units, so a cut never splits an emoji.
      const left = [...x]
      if (left.length <= LONG_STRING) return x
      count++
      return `${left.slice(0, KEEP).join('')}… [${(left.length - KEEP).toLocaleString('en-US')} more characters]`
    }
    if (Array.isArray(x)) return x.map(walk)
    if (x !== null && typeof x === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, val] of Object.entries(x)) setOwn(out, k, walk(val))
      return out
    }
    return x
  }
  const value = walk(v) as T
  return { value, count }
}
