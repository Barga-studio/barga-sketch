import test from 'node:test'
import assert from 'node:assert/strict'
import { reattach } from './labels.js'

const label = { id: 'l', type: 'rectangle', x: 0, y: 0, width: 200, height: 100, boundElements: [{ id: 'a', type: 'arrow' }] }
const arrow = (x, y, bound = true) => ({
  id: 'a', type: 'arrow', x, y, points: [[0, 0], [-100, 0]], customData: { label: 'l' },
  startBinding: bound ? { elementId: 'l', focus: 0, gap: 4 } : null,
})

test('a properly attached arrow is left alone', () => {
  assert.deepEqual(reattach([label, arrow(-4, 50)]), [])
})

test('an arrow moved alone comes back to the label, the tip stays where it was put', () => {
  const [c] = reattach([{ ...label, boundElements: [] }, arrow(-300, 50, false)])
  assert.equal(c.id, 'a')
  assert.deepEqual([c.patch.x, c.patch.y], [-4, 50])
  assert.deepEqual([c.patch.x + c.patch.points[1][0], c.patch.y + c.patch.points[1][1]], [-400, 50])
  assert.equal(c.patch.startBinding.elementId, 'l')
})

test('the arrow disappears with its label', () => {
  assert.deepEqual(reattach([{ ...label, isDeleted: true }, arrow(-4, 50)]), [{ id: 'a', patch: { isDeleted: true } }])
})

test('label, text and arrow leave the frame', () => {
  const inFrame = (el) => ({ ...el, frameId: 'frame' })
  const c = reattach([inFrame({ ...label, customData: { zone: 'Label' } }), inFrame({ id: 't', type: 'text', containerId: 'l' }), inFrame(arrow(-4, 50)), inFrame({ id: 'other', type: 'rectangle' })])
  assert.deepEqual(c, ['l', 't', 'a'].map((id) => ({ id, patch: { frameId: null } })))
})
