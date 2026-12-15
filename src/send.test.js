import test from 'node:test'
import assert from 'node:assert/strict'
import { frameElements, listFrames } from './send.js'

const frame = (id, x) => ({ id, type: 'frame', name: 'Desktop 1440', x, y: 0, width: 1000, height: 600 })
const label = (id, x, y) => ({ id, type: 'rectangle', x, y, width: 200, height: 80, customData: { zone: 'Label' } })
const arrow = (id, from, x, y, tip) => ({ id, type: 'arrow', x, y, points: [[0, 0], tip], customData: { label: from } })

const scene = [
  frame('A', 0),
  { id: 'heading', type: 'text', x: 50, y: 50, frameId: 'A' },
  { id: 'button', type: 'rectangle', x: 50, y: 200, frameId: 'A' },
  { id: 'button-text', type: 'text', containerId: 'button', frameId: 'A' },
  frame('B', 2000),
  { id: 'other', type: 'rectangle', x: 2100, y: 100, frameId: 'B' },
  { id: 'try', type: 'line', x: 1200, y: 900, frameId: null },
  label('l1', 1100, 100), // outside frame A, but its arrow points inside
  { id: 'l1-text', type: 'text', containerId: 'l1' },
  arrow('a1', 'l1', 1100, 140, [-300, 60]),
  label('l2', 1300, 300), // points to frame B
  arrow('a2', 'l2', 1500, 340, [700, 0]),
  label('l3', 100, 400), // placed in frame A, arrow pointing outside
  arrow('a3', 'l3', 100, 440, [-400, 0]),
]

test('sending a frame: its content and the labels about it, nothing else', () => {
  assert.deepEqual(frameElements(scene, 'A').map((el) => el.id), ['A', 'heading', 'button', 'button-text', 'l1', 'l1-text', 'a1', 'l3', 'a3'])
  assert.deepEqual(frameElements(scene, 'B').map((el) => el.id), ['B', 'other', 'l2', 'a2'])
  assert.equal(frameElements(scene, 'unknown').length, scene.length)
})

test('list of frames: namesakes numbered, frame at the centre of the view by default', () => {
  assert.deepEqual(listFrames(scene, 2500, 300), { frames: [{ id: 'A', name: 'Desktop 1440 (1)' }, { id: 'B', name: 'Desktop 1440 (2)' }], default: 'B' })
  assert.equal(listFrames(scene, 1500, 300).default, 'A')
  assert.deepEqual(listFrames([], 0, 0), { frames: [], default: 'all' })
})
