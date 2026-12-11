import { assert, describe, test } from 'orca/testing'
import { foldSummary, insideString, wordPattern } from './code-text'

describe('code text scans', () => {
  test('a folded object counts its fields, an array its items, at their own depth', () => {
    assert.equal(foldSummary('{ "a": 1, "b": { "c": 2, "d": 3 } }'), '2 fields')
    assert.equal(foldSummary('[1, [2, 3], "x,y"]'), '3 items')
    assert.equal(foldSummary('[1,]'), '1 item')
    assert.equal(foldSummary('{}'), '0 fields')
  })

  test('the cursor is inside a string only past an unclosed quote', () => {
    assert.equal(insideString("{ a: 'x", 7, `'"`), true)
    assert.equal(insideString("{ a: 'x' }", 9, `'"`), false)
    assert.equal(insideString("{ a: 'it\\'s", 11, `'"`), true)
    assert.equal(insideString('{ a: "x', 7, ''), false)
  })

  test('the word before the cursor takes the extra characters the field allows', () => {
    assert.equal(wordPattern('_$.').exec('{ address.ci')?.[0], 'address.ci')
    assert.equal(wordPattern('_$').exec('db.orders.fi')?.[0], 'fi')
    assert.equal(wordPattern('-_').exec('max-w')?.[0], 'max-w')
    assert.equal(wordPattern('_$.').exec('{ $g')?.[0], '$g')
  })
})
