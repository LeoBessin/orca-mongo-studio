// What a query field (filter, projection, sort, collation) or a document being edited suggests as
// you type, and where its problem sits, in the shape the panel's CodeInput takes. Pure; tested in
// query-completions.test.ts.
import { shellProblem } from './shell-parse'
import { bracketProblem } from './shell-call'
import { COLLECTION_METHODS, FIND_CURSOR_METHODS, GLOBALS, PROJECTION_OPERATORS, QUERY_OPERATORS, STAGES, type VocabItem } from './shell-vocab'

export type QueryInputKind = 'filter' | 'projection' | 'sort' | 'collation' | 'statement'

/** Orca's `Completion`; declared here since Orca's typings only have it from catalog 5. */
export type CodeCompletion = { label: string; detail?: string; insert?: string; kind?: 'field' | 'operator' | 'function' | 'keyword' | 'value' }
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
