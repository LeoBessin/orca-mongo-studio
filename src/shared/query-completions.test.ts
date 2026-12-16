import { assert, describe, test } from 'orca/testing'
import { documentCompletions, pipelineCompletions, pipelineDiagnostics, queryCompletions, queryDiagnostics, stageCompletions, valueDiagnostics } from './query-completions'

const labels = (items: { label: string }[]) => items.map((i) => i.label)

describe('query field suggestions', () => {
  test('a filter offers its fields first, then query operators and value helpers', () => {
    const items = labels(queryCompletions('filter', ['_id', 'status']))
    assert.deepEqual(items.slice(0, 2), ['_id', 'status'])
    assert.ok(items.includes('$gt'))
    assert.ok(items.includes('ObjectId'))
    assert.ok(!items.includes('db'))
    assert.ok(!items.includes('$set'))
  })

  test('a document offers each field name once, as it is written there, then value helpers but no operators', () => {
    const items = labels(documentCompletions(['_id', 'payment', 'payment.method', 'items.0.sku', 'method']))
    assert.deepEqual(items.slice(0, 5), ['_id', 'payment', 'method', 'items', 'sku'])
    assert.ok(items.includes('ObjectId'))
    assert.ok(items.includes('ISODate'))
    assert.ok(items.includes('true'))
    assert.ok(!items.includes('$gt'))
  })

  test('a document field name that is not a plain name goes in quotes', () => {
    const items = documentCompletions(['first-name', '2nd', "it's", 'status'])
    assert.deepEqual(items.slice(0, 4).map((i) => [i.label, i.insert]), [['first-name', "'first-name'"], ['2nd', "'2nd'"], ["it's", "'it\\'s'"], ['status', undefined]])
  })

  test('a sort offers only fields, a collation only its options', () => {
    assert.deepEqual(labels(queryCompletions('sort', ['a', 'b.c'])), ['a', 'b.c'])
    assert.ok(labels(queryCompletions('collation', ['a'])).includes('locale'))
    assert.ok(!labels(queryCompletions('collation', ['a'])).includes('a'))
  })
})

describe('query field problems', () => {
  test('mark the character where parsing stopped', () => {
    assert.deepEqual(queryDiagnostics('filter', '{ a: 1 b: 2 }', 'x'), [{ from: 7, to: 8, message: 'x' }])
  })

  test('mark the last character when the text stops early, and nothing when it parses', () => {
    assert.deepEqual(queryDiagnostics('filter', '{ a: ', 'x'), [{ from: 4, to: 5, message: 'x' }])
    assert.deepEqual(queryDiagnostics('filter', '{ a: 1 }', 'x'), [])
    assert.deepEqual(queryDiagnostics('filter', '  ', 'x'), [])
  })
})

describe('aggregation field suggestions', () => {
  test('a $match is a filter and a $sort takes field names', () => {
    assert.deepEqual(labels(stageCompletions('$match', ['status'])), labels(queryCompletions('filter', ['status'])))
    assert.deepEqual(labels(stageCompletions('$sort', ['a', 'b.c'])), ['a', 'b.c'])
    assert.deepEqual(stageCompletions('$limit', ['a']), [])
  })

  test('a $group offers field paths in quotes, accumulators and expressions, each once', () => {
    const items = stageCompletions('$group', ['total', 'payment.method', "it's"])
    assert.deepEqual(items.slice(0, 3).map((i) => [i.label, i.insert, i.quoted]), [['$total', "'$total'", '$total'], ['$payment.method', "'$payment.method'", '$payment.method'], ["$it's", "'$it\\'s'", "$it's"]])
    const names = labels(items)
    assert.ok(names.includes('$sum') && names.includes('$push') && names.includes('$cond'))
    assert.equal(names.filter((n) => n === '$sum').length, 1)
    assert.ok(!names.includes('total'), 'a $group names its own outputs, not the fields')
  })

  test('a field named like an operator keeps both: the field path and the operator insert different things', () => {
    const group = stageCompletions('$group', ['count']).filter((i) => i.label === '$count')
    assert.deepEqual(group.map((i) => [i.detail, i.insert]), [['field path', "'$count'"], ['accumulator', undefined]])
    const pipeline = pipelineCompletions(['count', 'type']).filter((i) => i.label === '$count' || i.label === '$type')
    assert.deepEqual(pipeline.map((i) => [i.label, i.detail]), [['$count', 'aggregation stage'], ['$count', 'field path'], ['$type', 'field path'], ['$type', 'query operator']])
  })

  test('$setWindowFields offers field names too, for its sortBy', () => {
    const names = labels(stageCompletions('$setWindowFields', ['date']))
    assert.deepEqual(names.slice(0, 2), ['date', '$date'])
    assert.ok(names.includes('$sum'))
  })

  test('another stage offers fields, field paths and expressions, but no query operators', () => {
    const names = labels(stageCompletions('$project', ['total']))
    assert.deepEqual(names.slice(0, 2), ['total', '$total'])
    assert.ok(names.includes('$concat'))
    assert.ok(!names.includes('$regex'))
  })

  test('the whole pipeline offers stage names first, then what their values hold', () => {
    const names = labels(pipelineCompletions(['status']))
    assert.equal(names[0], '$match')
    assert.ok(names.includes('status') && names.includes('$status') && names.includes('$gte') && names.includes('$sum') && names.includes('ObjectId'))
    assert.equal(new Set(names).size, names.length, 'each operator once')
  })
})

describe('aggregation field problems', () => {
  test("a stage's value marks where it stops parsing, and takes a number or a string as well as a document", () => {
    assert.deepEqual(valueDiagnostics('{ a: 1 b: 2 }', 'x'), [{ from: 7, to: 8, message: 'x' }])
    assert.deepEqual(valueDiagnostics('{ a: ', 'x'), [{ from: 4, to: 5, message: 'x' }])
    assert.deepEqual(valueDiagnostics('10', 'x'), [])
    assert.deepEqual(valueDiagnostics("'$items'", 'x'), [])
    assert.deepEqual(valueDiagnostics(' ', 'x'), [])
  })

  test('the pipeline marks an array where it stops parsing, and a statement where its brackets stop matching', () => {
    assert.deepEqual(pipelineDiagnostics('[{ $match: { a: 1 } }, { $count: ]', 'x'), [{ from: 33, to: 34, message: 'x' }])
    assert.deepEqual(pipelineDiagnostics('db.orders.aggregate([{ $match: { a: 1 } ])', 'x'), [{ from: 40, to: 41, message: 'x' }])
    assert.deepEqual(pipelineDiagnostics("[{ $count: 'n' }]", 'x'), [])
  })

  test("a statement whose brackets match marks where its pipeline stops parsing, options or not", () => {
    const text = 'db.orders.aggregate([{ $match: { a: 1 b: 2 } }])'
    assert.deepEqual(pipelineDiagnostics(text, 'x'), [{ from: text.indexOf('b:'), to: text.indexOf('b:') + 1, message: 'x' }])
    const withOptions = 'db.orders.aggregate([{ $match: { a: 1 b: 2 } }], { allowDiskUse: true });'
    assert.deepEqual(pipelineDiagnostics(withOptions, 'x'), [{ from: withOptions.indexOf('b:'), to: withOptions.indexOf('b:') + 1, message: 'x' }])
    assert.deepEqual(pipelineDiagnostics("db.orders.aggregate([{ $count: 'n' }], { allowDiskUse: true })", 'x'), [])
  })
})
