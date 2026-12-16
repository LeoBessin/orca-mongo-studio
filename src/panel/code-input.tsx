// The panel's code fields: a query (filter, projection, sort, collation, a whole statement) and an
// aggregation's (a stage's value, the whole pipeline as text). Each is a CodeInput with
// highlighting, suggestions of the collection's fields and of what fits there, and where the text
// stops parsing underlined.
import { CodeInput, type UiNode } from '../ui'
import {
  pipelineCompletions,
  pipelineDiagnostics,
  queryCompletions,
  queryDiagnostics,
  stageCompletions,
  statementDiagnostics,
  valueDiagnostics,
  type CodeCompletion,
  type QueryInputKind
} from '../shared/query-completions'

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
// render from rebuilding a few hundred suggestions. Keyed by field kind, stage operator or
// `pipeline`; a stage read from text can name any operator, so past MAX_KEYS it starts again.
const MAX_KEYS = 64
const cache = new Map<string, { fields: readonly string[]; items: CodeCompletion[] }>()
function cached(key: string, fields: readonly string[], build: () => CodeCompletion[]): CodeCompletion[] {
  const hit = cache.get(key)
  if (hit && hit.fields.length === fields.length && hit.fields.every((f, i) => f === fields[i])) return hit.items
  const items = build()
  if (!hit && cache.size >= MAX_KEYS) cache.clear()
  cache.set(key, { fields: [...fields], items })
  return items
}
const completionsFor = (kind: QueryInputKind, fields: readonly string[]) => cached(kind, fields, () => queryCompletions(kind, fields))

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

/**
 * An aggregation field: a stage's value when `stage` names its operator (3 to 16 lines), else the
 * whole pipeline as text (8 to 32 lines, with line numbers and folding, as a long text names its
 * problems by line). Cmd/Ctrl+Enter submits. `error` is the message shown under it; where the
 * text stops parsing is underlined.
 */
export function PipelineCodeInput({ box, stage, fields = [], error }: { box: CodeBox; stage?: string; fields?: readonly string[]; error?: string | undefined }): UiNode {
  const { onSubmit, ...rest } = box
  const whole = stage === undefined
  return (
    <CodeInput
      {...rest}
      language="javascript"
      rows={whole ? 8 : 3}
      maxRows={whole ? 32 : 16}
      {...(whole ? { lineNumbers: true, fold: true } : {})}
      completions={whole ? cached('pipeline', fields, () => pipelineCompletions(fields)) : cached(`stage ${stage}`, fields, () => stageCompletions(stage, fields))}
      quotes={`'"\``}
      diagnostics={!error ? [] : whole ? pipelineDiagnostics(box.value, error) : valueDiagnostics(box.value, error)}
      {...(onSubmit ? { onSubmit: () => onSubmit() } : {})}
    />
  )
}
