// Documents shown as code: one array, long strings shortened.
import { assert, describe, test } from 'orca/testing'
import { arrayText, LONG_STRING, shortenLongStrings } from './shown-docs'

describe('arrayText', () => {
  test('lays out documents like JSON.stringify of the array', () => {
    const docs = [{ a: 1, b: [1, 2] }, { c: { d: 'e' } }]
    assert.equal(arrayText(docs.map((d) => JSON.stringify(d, null, 2))), JSON.stringify(docs, null, 2))
  })

  test('an empty array', () => {
    assert.equal(arrayText([]), '[]')
  })
})

describe('shortenLongStrings', () => {
  test('cuts each long string to its start and how much was left out, anywhere in the value', () => {
    const poly = 'B'.repeat(4000)
    const { value, count } = shortenLongStrings({ _id: 'r1', options: { flexipoly: [poly, poly], waypoints: ['Creutzwald, 57150, FRA'] } })
    assert.equal(count, 2)
    const shown = value.options.flexipoly[0]!
    assert.equal(shown, `${'B'.repeat(120)}… [3,880 more characters]`)
    assert.deepEqual(value.options.waypoints, ['Creutzwald, 57150, FRA'], 'short strings are kept')
    assert.equal(value._id, 'r1')
    for (const line of JSON.stringify(value, null, 2).split('\n')) assert.ok(line.length <= LONG_STRING, 'no line runs past a long string')
  })

  test('a string of exactly the limit is kept, one past it is cut', () => {
    assert.equal(shortenLongStrings({ s: 'x'.repeat(LONG_STRING) }).count, 0)
    assert.equal(shortenLongStrings({ s: 'x'.repeat(LONG_STRING + 1) }).count, 1)
  })

  test('counts characters, so an emoji is never split', () => {
    const { value } = shortenLongStrings({ s: '😀'.repeat(LONG_STRING + 10) })
    assert.ok(value.s.startsWith('😀'.repeat(120) + '…'))
    assert.equal(shortenLongStrings({ s: '😀'.repeat(LONG_STRING) }).count, 0, 'two UTF-16 units each, still within the limit')
  })

  test('leaves the original alone, and keeps a __proto__ key as data', () => {
    const doc = JSON.parse('{"__proto__": {"a": 1}, "s": "' + 'y'.repeat(400) + '"}')
    const { value } = shortenLongStrings(doc)
    assert.equal(doc.s.length, 400)
    assert.deepEqual(Object.keys(value), ['__proto__', 's'])
  })
})
