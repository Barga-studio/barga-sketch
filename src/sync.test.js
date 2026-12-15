import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseSketch } from './sync.js'

const s = (savedAt, n = 1) => ({ savedAt, elements: Array(n).fill({}) })

test('on opening: the Mac is the reference, except for local work it has not received', () => {
  assert.deepEqual(chooseSketch(null, null), { sketch: null, toSave: false })
  assert.deepEqual(chooseSketch(null, s(5)), { sketch: s(5), toSave: false })
  // nothing on the Mac: the local copy is transferred to it
  assert.deepEqual(chooseSketch(s(7), null, 7), { sketch: s(7), toSave: true })
  assert.deepEqual(chooseSketch(s(undefined), null), { sketch: s(undefined), toSave: true })
  // local copy already received by the Mac: the Mac wins, even if changed from another device
  assert.deepEqual(chooseSketch(s(3), s(5), 3), { sketch: s(5), toSave: false })
  assert.deepEqual(chooseSketch(s(5), s(5), 5), { sketch: s(5), toSave: false })
  // local work not received and more recent: it wins and goes back to the Mac
  assert.deepEqual(chooseSketch(s(8), s(5), 4), { sketch: s(8), toSave: true })
  // local work not received but the Mac has changed since, or a copy from before saving on the Mac: we ask
  assert.deepEqual(chooseSketch(s(4), s(5), 2), { conflict: true })
  assert.deepEqual(chooseSketch(s(undefined), s(5)), { conflict: true })
  // same timestamp on both sides: it is the same sketch, no question
  assert.deepEqual(chooseSketch(s(5), s(5)), { sketch: s(5), toSave: false })
  // an empty local copy never raises the question
  assert.deepEqual(chooseSketch(s(undefined, 0), s(5)), { sketch: s(5), toSave: false })
})
