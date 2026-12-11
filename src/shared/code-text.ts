// Text scans for the HTML panel's code components (src/html/code.tsx): what a folded bracket
// holds, whether the cursor is inside a string, and the word before the cursor. Pure; tested in
// code-text.test.ts.

/** What a folded `{…}` or `[…]` holds, counted at its own depth, skipping strings. */
export function foldSummary(text: string): string {
  const open = text[0]
  let depth = 0
  let items = 0
  let any = false
  let quote = ''
  for (let i = 1; i < text.length - 1; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      any = true
    } else if (c === '{' || c === '[' || c === '(') {
      depth++
      any = true
    } else if (c === '}' || c === ']' || c === ')') depth--
    else if (c === ',' && depth === 0) items++
    else if (!/\s/.test(c)) any = true
  }
  // A trailing comma before the closing bracket doesn't start another item.
  const trailing = /,\s*$/.test(text.slice(0, -1))
  const n = any ? items + (trailing ? 0 : 1) : 0
  return open === '[' ? `${n} item${n === 1 ? '' : 's'}` : `${n} field${n === 1 ? '' : 's'}`
}

/** Whether `pos` is inside a string opened by one of `quotes`, scanning at most 16 KiB back. */
export function insideString(text: string, pos: number, quotes: string): boolean {
  let quote = ''
  for (let i = Math.max(0, pos - 16384); i < pos; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (quotes.includes(c)) quote = c
  }
  return quote !== ''
}

/** The word that ends at the cursor: letters, combining marks, digits and `wordChars`. */
export function wordPattern(wordChars: string): RegExp {
  const extra = wordChars.replace(/[\\\]^-]/g, '\\$&')
  return new RegExp(`[\\p{L}\\p{M}\\p{N}${extra}]*$`, 'u')
}
