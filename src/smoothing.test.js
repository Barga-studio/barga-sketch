import test from 'node:test'
import assert from 'node:assert/strict'
import { createStabilizer, finalize, radiusFor } from './smoothing.js'

const shaky = Array.from({ length: 101 }, (_, i) => [i * 4, Math.sin(i) * 3]) // 400 px straight line that jitters by ±3 px
const draw = (points, smoothing) => {
  const s = createStabilizer(radiusFor(smoothing))
  return [...points.map((p) => s.follow(p)).filter(Boolean), points.at(-1)] // on lift, the brush joins the pencil
}
const deviation = (points) => Math.max(...points.slice(0, -1).map((p) => Math.abs(p[1])))

test('smoothing 0: the brush follows the pencil point by point', () => {
  assert.deepEqual(draw(shaky, 0).slice(0, -1), shaky)
})

test('the higher the smoothing, the less the stroke jitters', () => {
  assert.ok(deviation(draw(shaky, 30)) < 3, 'at 30')
  assert.ok(deviation(draw(shaky, 70)) < deviation(draw(shaky, 30)), 'at 70')
  assert.ok(deviation(draw(shaky, 70)) < 0.6, `at 70: ${deviation(draw(shaky, 70))}`)
})

test('smoothing 100: a straight line from start to end', () => {
  assert.deepEqual(draw(shaky, 100), [shaky[0], shaky.at(-1)])
})

test('finalize thins out the points, closes a loop and ignores a simple tap', () => {
  const straight = Array.from({ length: 50 }, (_, i) => [i * 2, 0])
  assert.deepEqual(finalize(straight, 0.75), { points: [straight[0], straight.at(-1)], closed: false })
  const circle = Array.from({ length: 121 }, (_, i) => [Math.cos((i / 125) * 2 * Math.PI) * 100, Math.sin((i / 125) * 2 * Math.PI) * 100])
  const loop = finalize(circle, 0.75)
  assert.ok(loop.closed && loop.points.length < circle.length && loop.points.length > 8)
  assert.deepEqual(loop.points.at(-1), loop.points[0])
  assert.equal(finalize([[5, 5], [5.5, 5.2]], 0.75), null)
})
