// A document's values as the Table and the Tree colour them: each BSON type's kind (a number, an
// id, a date…), and a value as a cell or a tree field of that kind.
import { BSON_TYPE_LABELS, bsonType, valueText, type BsonType, type JsonValue, type Truncated } from '../shared/ejson-view'
import type { ValueCell, ValueKind } from '../ui'

const KINDS: Record<BsonType, ValueKind> = {
  double: 'number',
  int: 'number',
  long: 'number',
  decimal: 'number',
  string: 'string',
  symbol: 'string',
  objectId: 'id',
  uuid: 'id',
  date: 'date',
  timestamp: 'date',
  bool: 'bool',
  null: 'null',
  undefined: 'null',
  array: 'array',
  object: 'object',
  binData: 'binary',
  regex: 'other',
  javascript: 'other',
  minKey: 'other',
  maxKey: 'other',
  dbPointer: 'other',
  truncated: 'other'
}

/** The kind values of a BSON type are drawn as (a schema's type shares, say). */
export function kindOfType(t: BsonType): ValueKind {
  return KINDS[t]
}

/** A value's kind; a value cut for the page takes the kind of what it was. */
export function valueKind(v: JsonValue): ValueKind {
  const t = bsonType(v)
  if (t !== 'truncated') return KINDS[t]
  const kind = (v as Truncated).$msTruncated.kind
  return kind === 'binary' ? 'binary' : kind
}

/** A value as a cell. An ObjectId or a UUID shows its hex alone (its colour and its column or tag
 *  say what it is), with the whole value as the tooltip. */
export function valueCell(v: JsonValue, max: number): ValueCell {
  const text = valueText(v, max)
  const inner = valueKind(v) === 'id' ? /^(?:ObjectId|UUID)\((.*)\)$/.exec(text)?.[1] : undefined
  return inner === undefined ? { type: 'value', text, kind: valueKind(v) } : { type: 'value', text: inner, kind: 'id', title: text }
}

/** A Tree item's field: its name, its value and its type (`[2]` for an array's item). */
export function fieldOf(name: string | number, v: JsonValue, max: number): { name: string; value: ValueCell; tag: string } {
  return { name: typeof name === 'number' ? `[${name}]` : name, value: valueCell(v, max), tag: BSON_TYPE_LABELS[bsonType(v)] }
}

/** True when every value given is a number, so its column lines up on the right. */
export function allNumbers(values: readonly (JsonValue | undefined)[]): boolean {
  const present = values.filter((v): v is JsonValue => v !== undefined)
  return present.length > 0 && present.every((v) => valueKind(v) === 'number')
}
