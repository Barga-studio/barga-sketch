import test from 'node:test'
import assert from 'node:assert/strict'
import { arrangeLayers } from './layers.js'

test('a new element takes the active layer, the other layers lock and go underneath', () => {
  const elements = [
    { id: 'heading', type: 'text', customData: { layer: 'foreground' } },
    { id: 'photo', type: 'rectangle', customData: { layer: 'background' } },
    { id: 'frame', type: 'frame' },
    { id: 'new', type: 'line' },
  ]
  const { corrections, order } = arrangeLayers(elements, 'foreground')
  assert.deepEqual(order, ['frame', 'photo', 'heading', 'new'])
  assert.deepEqual(corrections, [
    { id: 'photo', patch: { locked: true } },
    { id: 'new', patch: { customData: { layer: 'foreground' } } },
  ])
})

test('a label goes to Notes and stays movable; a text follows its container', () => {
  const elements = [
    { id: 'l', type: 'rectangle', customData: { zone: 'Label' } },
    { id: 't', type: 'text', containerId: 'l' },
    { id: 'button', type: 'rectangle', customData: { layer: 'foreground' }, locked: true },
    { id: 'caption', type: 'text', containerId: 'button' },
  ]
  const { corrections, order } = arrangeLayers(elements, 'background')
  assert.deepEqual(order, ['button', 'caption', 'l', 't'])
  assert.deepEqual(corrections, [
    { id: 'l', patch: { customData: { zone: 'Label', layer: 'notes' } } },
    { id: 't', patch: { customData: { layer: 'notes' } } },
    { id: 'caption', patch: { customData: { layer: 'foreground' }, locked: true } },
  ])
})

test('nothing to do when everything is already arranged', () => {
  const elements = [{ id: 'a', type: 'line', customData: { layer: 'background' }, locked: false }]
  assert.deepEqual(arrangeLayers(elements, 'background'), { corrections: [], order: null })
})

test('hiding a layer makes it transparent and locked, showing it again restores its opacity', () => {
  const photo = { id: 'photo', type: 'rectangle', opacity: 60, customData: { layer: 'background' }, locked: true }
  const hide = arrangeLayers([photo], 'foreground', ['background']).corrections
  assert.deepEqual(hide, [{ id: 'photo', patch: { customData: { layer: 'background', opacityBefore: 60 }, opacity: 0 } }])
  const hidden = { ...photo, ...hide[0].patch }
  assert.deepEqual(arrangeLayers([hidden], 'foreground', ['background']).corrections, [])
  assert.deepEqual(arrangeLayers([hidden], 'foreground', []).corrections, [{ id: 'photo', patch: { customData: { layer: 'background' }, opacity: 60 } }])
  // the active layer cannot be hidden
  assert.deepEqual(arrangeLayers([{ ...photo, locked: false }], 'background', ['background']).corrections, [])
})

test('an element locked by hand stays locked on its active layer', () => {
  const el = { id: 'a', type: 'line', customData: { layer: 'foreground', manualLock: true }, locked: false }
  assert.deepEqual(arrangeLayers([el], 'foreground').corrections, [{ id: 'a', patch: { locked: true } }])
})
