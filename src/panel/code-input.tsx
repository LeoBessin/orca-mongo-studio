// A query text field (filter, projection, sort, collation, a whole statement): a CodeInput with
// highlighting, suggestions of the collection's fields and of operators, and where the query
// stops parsing underlined.
import { CodeInput, type UiNode } from '../ui'
import { queryCompletions, queryDiagnostics, statementDiagnostics, type CodeCompletion, type QueryInputKind } from '../shared/query-completions'

export type CodeBox = {
  label: string
  labelHidden?: boolean
  value: string
  placeholder?: string
  invalid?: boolean
  onChange: (value: string) => void
  onSubmit?: () => void
}

// The vocabulary only changes with the collection's sampled fields; reusing the array keeps each
// render from rebuilding a few hundred suggestions.
const cache = new Map<string, { fields: readonly string[]; items: CodeCompletion[] }>()
function completionsFor(kind: QueryInputKind, fields: readonly string[]): CodeCompletion[] {
  const hit = cache.get(kind)
  if (hit && hit.fields.length === fields.length && hit.fields.every((f, i) => f === fields[i])) return hit.items
  const items = queryCompletions(kind, fields)
  cache.set(kind, { fields: [...fields], items })
  return items
}

/**
 * One query field. `multi` is the box Format opens (3 to 12 lines, Cmd/Ctrl+Enter runs); otherwise
 * one line, where Enter runs. `error` is the message shown under it; where the text stops parsing
 * is underlined.
 */
export function QueryCodeInput({ box, kind, multi, fields = [], error }: { box: CodeBox; kind: QueryInputKind; multi: boolean; fields?: readonly string[]; error?: string | undefined }): UiNode {
  const { onSubmit, ...rest } = box
  return (
    <CodeInput
      {...rest}
      language="javascript"
      rows={multi ? (kind === 'statement' ? 2 : 3) : 1}
      // One line wraps and grows with a long query rather than hiding it.
      maxRows={multi ? 12 : 4}
      completions={completionsFor(kind, fields)}
      // A statement chains methods (`db.orders.find`): a dot starts a new word there. Elsewhere a
      // dotted path (`address.city`) completes whole.
      {...(kind === 'statement' ? { wordChars: '_$' } : {})}
      // Nothing to suggest inside a string; keys, operators, helpers and booleans everywhere else.
      quotes={`'"\``}
      // A statement marks where its brackets stop matching; its other problems say where in words.
      diagnostics={!error ? [] : kind === 'statement' ? statementDiagnostics(box.value, error) : queryDiagnostics(kind, box.value, error)}
      {...(onSubmit ? { onSubmit: () => onSubmit() } : {})}
    />
  )
}
