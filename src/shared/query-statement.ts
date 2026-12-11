// The query bar's fields as one shell statement, for the collection tab's Shell mode:
// `db.getCollection("orders").find({ status: 'A' }).sort({ at: -1 }).limit(5)`. The fields' text
// is kept as typed (comments, layout, BSON constructors), not parsed and printed again. Pure.
import type { QueryText } from '../protocol'
import { tokenize } from './js-scan'

/** Past this length a statement puts each cursor method on a line of its own. */
const ONE_LINE_MAX = 80

/** A field's text as an argument: one that ends in a `//` comment gets a line break after it, or
 *  the comment would swallow the `)` and everything after it on the line. */
function argument(text: string): string {
  const trimmed = text.trim()
  const last = tokenize(trimmed, { comments: true }).at(-1)
  return last?.type === 'comment' && last.value.startsWith('//') ? `${trimmed}\n` : trimmed
}

/** The statement a Shell mode tab starts with and that the query bar's fields stand for. */
export function queryStatement(collection: string, text: QueryText): string {
  const filter = argument(text.filter) || '{}'
  const projection = argument(text.projection)
  const head = `db.getCollection(${JSON.stringify(collection)}).find(${filter}${projection ? `, ${projection}` : ''})`
  const chain = (['sort', 'collation', 'skip', 'limit'] as const).filter((k) => text[k].trim()).map((k) => `.${k}(${argument(text[k])})`)
  const flat = head + chain.join('')
  if (chain.length === 0 || (flat.length <= ONE_LINE_MAX && !flat.includes('\n'))) return flat
  return [head, ...chain.map((c) => `  ${c}`)].join('\n')
}
