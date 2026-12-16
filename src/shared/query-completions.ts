// What a query field (filter, projection, sort, collation), an aggregation field (a stage's value,
// the whole pipeline) or a document being edited suggests as you type, and where its problem sits,
// in the shape the panel's CodeInput takes. Pure; tested in query-completions.test.ts.
import { parseShell, ShellParseError, shellProblem } from './shell-parse'
import { bracketProblem, isShellStatement } from './shell-call'
import { chainBefore, chainTarget, tokenize } from './js-scan'
import { ACCUMULATORS, COLLECTION_METHODS, EXPRESSION_OPERATORS, FIND_CURSOR_METHODS, GLOBALS, PROJECTION_OPERATORS, QUERY_OPERATORS, STAGES, type VocabItem } from './shell-vocab'

export type QueryInputKind = 'filter' | 'projection' | 'sort' | 'collation' | 'statement'

/** Orca's `Completion`; declared here since Orca's typings only have it from catalog 5. `quoted`
 *  is what it inserts inside a string, where it is then offered too (the panel's CodeInput). */
export type CodeCompletion = { label: string; detail?: string; insert?: string; quoted?: string; kind?: 'field' | 'operator' | 'function' | 'keyword' | 'value' }
export type CodeDiagnostic = { from: number; to: number; message: string; tone?: 'danger' | 'warning' }

// The value helpers a query can hold; the shell-only globals (db, print, use) can't appear there.
const VALUE_HELPERS = new Set(['ObjectId', 'ISODate', 'NumberInt', 'NumberLong', 'NumberDecimal', 'Long', 'Int32', 'Double', 'Decimal128', 'Timestamp', 'UUID', 'BinData', 'HexData', 'MinKey', 'MaxKey', 'DBRef'])
const HELPERS: CodeCompletion[] = GLOBALS.filter((g) => VALUE_HELPERS.has(g.label)).map((g) => ({ label: g.label, ...(g.detail ? { detail: g.detail } : {}), kind: 'function' }))
const LITERALS: CodeCompletion[] = ['true', 'false', 'null'].map((label) => ({ label, kind: 'value' }))
const COLLATION_KEYS: CodeCompletion[] = [
  ['locale', "'en', 'fr', 'simple'…"],
  ['strength', '1 base letters … 5 identical'],
  ['caseLevel', 'true: compare case at strength 1 or 2'],
  ['caseFirst', "'upper', 'lower' or 'off'"],
  ['numericOrdering', "true: '10' after '9'"],
  ['alternate', "'non-ignorable' or 'shifted'"],
  ['maxVariable', "'punct' or 'space'"],
  ['backwards', 'true: secondary differences from the end']
].map(([label, detail]) => ({ label: label!, detail: detail!, kind: 'keyword' }))

const operators = (items: VocabItem[], detail: string): CodeCompletion[] => items.map((o) => ({ label: o.label, detail: o.detail ?? detail, kind: 'operator' }))
const QUERY = operators(QUERY_OPERATORS, 'query operator')
const methods = (items: VocabItem[], detail: string): CodeCompletion[] => items.map((m) => ({ label: m.label, detail: m.detail ?? detail, kind: 'function' }))
// A collection tab's statement: db and getCollection to start it, then a collection method and
// its cursor's, and inside them what a filter or a pipeline holds.
const STATEMENT: CodeCompletion[] = [
  { label: 'db', detail: 'the current database', kind: 'keyword' },
  { label: 'getCollection', detail: 'db.getCollection(name)', kind: 'function' },
  ...methods(COLLECTION_METHODS, 'collection method'),
  ...methods(FIND_CURSOR_METHODS, 'cursor method'),
  ...operators(STAGES, 'aggregation stage')
]
const PROJECTION = operators(PROJECTION_OPERATORS, 'projection operator')

/** The suggestions for one field: the document's field names first, then what fits there. */
export function queryCompletions(kind: QueryInputKind, fields: readonly string[]): CodeCompletion[] {
  if (kind === 'collation') return COLLATION_KEYS
  const names: CodeCompletion[] = fields.map((label) => ({ label, detail: 'field', kind: 'field' }))
  switch (kind) {
    case 'filter':
      return [...names, ...QUERY, ...HELPERS, ...LITERALS]
    case 'projection':
      return [...names, ...PROJECTION, ...LITERALS]
    case 'sort':
      return names
    case 'statement':
      return [...names, ...STATEMENT, ...QUERY, ...HELPERS, ...LITERALS]
  }
}

/**
 * A whole document in shell syntax: field names, as a document writes them (each part of a
 * dotted path on its own, nested in its sub-document), then the value helpers and literals.
 * No operators: a document stores values, it doesn't query them.
 */
export function documentCompletions(paths: readonly string[]): CodeCompletion[] {
  const names = new Set<string>()
  for (const path of paths) for (const part of path.split('.')) if (part && !/^\d+$/.test(part)) names.add(part)
  return [...[...names].map(fieldCompletion), ...HELPERS, ...LITERALS]
}

/** A name a document can write bare (`status`), or in quotes (`'first-name'`, `'2nd'`). */
function fieldCompletion(label: string): CodeCompletion {
  if (/^[A-Za-z_$][\w$]*$/.test(label)) return { label, detail: 'field', kind: 'field' }
  return { label, detail: 'field', kind: 'field', insert: `'${label.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` }
}

/** The first of each label: accumulators and expressions share `$sum`, queries and expressions
 *  `$gt`, stages and accumulators `$count`. Only for operators, which insert their label: a field
 *  path with an operator's name (`$count`) inserts something else and is kept beside it. */
function unique(items: CodeCompletion[]): CodeCompletion[] {
  const seen = new Set<string>()
  return items.filter((i) => !seen.has(i.label) && Boolean(seen.add(i.label)))
}

const STAGE = operators(STAGES, 'aggregation stage')
const ACCUMULATING = unique([...operators(ACCUMULATORS, 'accumulator'), ...operators(EXPRESSION_OPERATORS, 'expression operator')])
const EXPRESSION = operators(EXPRESSION_OPERATORS, 'expression operator')
// Stage names come first in the pipeline text; the operators after them leave out the stages' names.
const IN_STAGES = unique([...STAGE, ...QUERY, ...ACCUMULATING]).slice(STAGE.length)

/** A field as an aggregation expression refers to it: `'$payment.method'`, or inside a string
 *  already, `$payment.method`. Typed after a `$`, so `$pay` offers it next to the operators. */
function fieldPaths(fields: readonly string[]): CodeCompletion[] {
  return fields.map((f) => ({ label: `$${f}`, detail: 'field path', kind: 'field', insert: `'$${f.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`, quoted: `$${f}` }))
}

/**
 * What one stage's value suggests, by its operator: a $match is a filter and a $sort takes field
 * names; $group and the other stages that accumulate take field paths, accumulators and
 * expressions ($setWindowFields field names too, for its sortBy); a number ($limit, $skip) takes
 * nothing; any other stage, fields, field paths and expressions.
 */
export function stageCompletions(op: string, fields: readonly string[]): CodeCompletion[] {
  const names: CodeCompletion[] = fields.map((label) => ({ label, detail: 'field', kind: 'field' }))
  switch (op) {
    case '$match':
      return queryCompletions('filter', fields)
    case '$sort':
      return names
    case '$limit':
    case '$skip':
      return []
    case '$unwind':
    case '$sortByCount':
      return fieldPaths(fields)
    case '$group':
    case '$bucket':
    case '$bucketAuto':
      return [...fieldPaths(fields), ...ACCUMULATING, ...HELPERS, ...LITERALS]
    case '$setWindowFields':
      return [...names, ...fieldPaths(fields), ...ACCUMULATING, ...HELPERS, ...LITERALS]
    default:
      return [...names, ...fieldPaths(fields), ...EXPRESSION, ...HELPERS, ...LITERALS]
  }
}

/** What the whole pipeline as text suggests: stage names first, then what their values hold. */
export function pipelineCompletions(fields: readonly string[]): CodeCompletion[] {
  const names: CodeCompletion[] = fields.map((label) => ({ label, detail: 'field', kind: 'field' }))
  return [...STAGE, ...names, ...fieldPaths(fields), ...IN_STAGES, ...HELPERS, ...LITERALS]
}

/** Where the text stops parsing, as one marked character, or none when it parses. */
export function queryDiagnostics(what: string, text: string, message: string, now = Date.now()): CodeDiagnostic[] {
  if (!text.trim()) return []
  const problem = shellProblem(text, what, { now })
  if (!problem) return []
  const from = Math.min(problem.offset, Math.max(0, text.length - 1))
  return [{ from, to: from + 1, message }]
}

/** A statement's brackets that stop matching, as one marked character, or none. */
export function statementDiagnostics(text: string, message: string): CodeDiagnostic[] {
  const problem = bracketProblem(text)
  if (!problem) return []
  const from = Math.min(problem.offset, Math.max(0, text.length - 1))
  return [{ from, to: from + 1, message }]
}

/** Where a value in shell syntax stops parsing (a stage's value: a document, a number or a
 *  string), as one marked character, or none when it parses. */
export function valueDiagnostics(text: string, message: string, now = Date.now()): CodeDiagnostic[] {
  if (!text.trim()) return []
  try {
    parseShell(text, { now })
    return []
  } catch (error) {
    if (!(error instanceof ShellParseError)) throw error
    const from = Math.min(error.offset, Math.max(0, text.length - 1))
    return [{ from, to: from + 1, message }]
  }
}

/** The pipeline as text: an array of stages marks where it stops parsing; an aggregate statement
 *  where its brackets stop matching, and once they match, where its pipeline stops parsing. */
export function pipelineDiagnostics(text: string, message: string, now = Date.now()): CodeDiagnostic[] {
  if (!isShellStatement(text)) return valueDiagnostics(text, message, now)
  const brackets = statementDiagnostics(text, message)
  const arg = brackets.length ? undefined : pipelineArgument(text)
  if (!arg) return brackets
  return valueDiagnostics(text.slice(arg.from, arg.to), message, now).map((d) => ({ ...d, from: d.from + arg.from, to: d.to + arg.from }))
}

/** Where an aggregate statement's first argument, its pipeline, sits in the text. */
function pipelineArgument(text: string): { from: number; to: number } | undefined {
  const tokens = tokenize(text)
  let end = tokens.length - 1
  while (end >= 0 && tokens[end]!.type === 'punct' && tokens[end]!.value === ';') end--
  const parts = end >= 0 ? chainBefore(tokens, end) : undefined
  const call = (parts && chainTarget(parts, tokens))?.methods[0]
  if (!call?.call || call.name !== 'aggregate' || !call.args) return undefined
  const [open, close] = call.args
  let depth = 0
  for (let j = open + 1; j < close; j++) {
    const t = tokens[j]!
    if (t.type !== 'punct') continue
    if ('([{'.includes(t.value)) depth++
    else if (')]}'.includes(t.value)) depth--
    else if (t.value === ',' && depth === 0) return { from: tokens[open]!.end, to: t.start }
  }
  return { from: tokens[open]!.end, to: tokens[close]!.start }
}
