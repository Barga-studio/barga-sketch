import test from 'node:test'
import assert from 'node:assert/strict'
import { dab, tiltOf } from './graphite.js'

test('pressing harder writes darker, not wider by much', () => {
  const light = dab(4, 1, 0.1, 0)
  const hard = dab(4, 1, 1, 0)
  assert.ok(hard.alpha > light.alpha * 3)
  assert.ok(hard.radius < light.radius * 1.5)
})

test('a pencil on its side draws wider and lighter', () => {
  const upright = dab(4, 1, 0.5, 0)
  const flat = dab(4, 1, 0.5, 1)
  assert.ok(flat.radius > upright.radius * 5)
  assert.ok(flat.alpha < upright.alpha)
})

test('tilt: a writing grip and a mouse are upright, a flat pencil is not', () => {
  assert.equal(tiltOf({ altitudeAngle: Math.PI / 2 }), 0)
  assert.equal(tiltOf({ altitudeAngle: Math.PI / 3 }), 0) // 30 degrees from vertical
  assert.equal(tiltOf({ altitudeAngle: Math.PI / 9 }), 1) // 70 degrees from vertical
  assert.equal(tiltOf({ tiltX: 0, tiltY: 0 }), 0)
  assert.equal(tiltOf({ tiltX: 50, tiltY: 0 }), 0.5)
})
