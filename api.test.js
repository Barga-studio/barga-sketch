import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readDesign, saveSend, listSends, sendFile, pickVariant, captureUrl, readCurrentSketch, writeCurrentSketch, pendingSend, putVariants } from './api.js'

test('readDesign reads name, colors and fonts from the frontmatter', () => {
  const md = '---\nname: Chez Luce\ncolors:\n  terracotta: "#c77b5a"\n  cream: "#f5f1eb"\ntypography:\n  display:\n    fontFamily: "Libre Baskerville"\n---\n\n# Title\n  fake: "#000000"\n'
  assert.deepEqual(readDesign(md), {
    name: 'Chez Luce',
    colors: [{ name: 'terracotta', hex: '#c77b5a' }, { name: 'cream', hex: '#f5f1eb' }],
    fonts: ['Libre Baskerville'],
  })
  assert.deepEqual(readDesign(''), { name: '', colors: [], fonts: [] })
})

test('saveSend writes image, scene and record, and refuses without an image', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch-'))
  const send = saveSend(project, { png: 'data:image/png;base64,AAAA', scene: '{}', mode: 'other', variants: 99 })
  const folder = path.join(project, 'design/sketch/sends', send.id)
  assert.deepEqual(fs.readdirSync(folder).sort(), ['scene.excalidraw', 'send.json', 'sketch.png'])
  assert.equal(send.mode, 'sketch')
  assert.equal(saveSend(project, { png: 'data:image/png;base64,AAAA', scene: '{}', mode: 'logo' }).mode, 'logo')
  assert.equal(send.variants, 6)
  assert.throws(() => saveSend(project, { png: 'x' }))
})

test('history: status follows the variants in place, picked variant, files served without leaving the folder', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch-'))
  assert.deepEqual(listSends(project), [])
  const { id } = saveSend(project, { png: 'data:image/png;base64,AAAA', scene: '{}', overVariant: { send: '2026-01-01T10-00-00', image: '2.jpg' } })
  assert.equal(listSends(project)[0].status, 'sent')
  assert.deepEqual(listSends(project)[0].overVariant, { send: '2026-01-01T10-00-00', image: '2.jpg' })

  const variants = path.join(project, 'design', 'sketch', 'sends', id, 'variants')
  fs.mkdirSync(variants)
  for (const f of ['10.jpg', '2.jpg', 'notes.txt']) fs.writeFileSync(path.join(variants, f), 'x')
  assert.deepEqual(listSends(project)[0].images, ['2.jpg', '10.jpg'])
  assert.equal(listSends(project)[0].status, 'variants ready')

  assert.equal(pickVariant(project, id, '2.jpg').status, 'picked')
  assert.throws(() => pickVariant(project, id, '3.jpg'), /not found/)
  assert.equal(pickVariant(project, id, null).status, 'variants ready')

  assert.ok(sendFile(project, id, 'sketch.png'))
  assert.ok(sendFile(project, id, 'variants', '2.jpg'))
  assert.equal(sendFile(project, id, 'send.json'), null)
  assert.equal(sendFile(project, id, 'variants', '..', 'send.json'), null)
  assert.equal(sendFile(project, '..', 'sketch.png'), null)
})

test('capture: only pages of the project\'s site', () => {
  assert.equal(captureUrl('http://localhost:3070', '/services'), 'http://localhost:3070/services')
  assert.equal(captureUrl('http://localhost:3070', ''), 'http://localhost:3070/')
  assert.throws(() => captureUrl('http://localhost:3070', 'http://192.168.1.1/admin'), /project's site/)
  assert.throws(() => captureUrl('http://localhost:3070', '//example.com/'), /project's site/)
})

test('current sketch: saved in the project, read back as is, refused if unreadable', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch-'))
  assert.equal(readCurrentSketch(project), null)
  const sketch = JSON.stringify({ savedAt: 1700000000000, elements: [{ id: 'a' }], files: {} })
  assert.deepEqual(writeCurrentSketch(project, sketch), { savedAt: 1700000000000 })
  assert.equal(readCurrentSketch(project), sketch)
  assert.throws(() => writeCurrentSketch(project, '{"elements":"no"}'), /unreadable/)
  assert.throws(() => writeCurrentSketch(project, 'not json'))
  assert.equal(readCurrentSketch(project), sketch) // a refused write does not damage the saved sketch
})

test('agent: a pending send is returned only once, and putting variants moves it to "ready"', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch-'))
  assert.equal(pendingSend(project), null)
  const { id } = saveSend(project, { png: 'data:image/png;base64,AAAA', scene: '{}' })
  assert.equal(pendingSend(project).id, id) // without claiming it: still pending
  const claimed = pendingSend(project, true)
  assert.equal(claimed.id, id)
  assert.ok(claimed.folder.endsWith(id))
  assert.equal(pendingSend(project, true), null)

  const image = path.join(project, 'a.JPG')
  fs.writeFileSync(image, 'x')
  assert.deepEqual(putVariants(project, id, [image, image]), ['1.jpg', '2.jpg'])
  assert.deepEqual(putVariants(project, id, [image]), ['1.jpg']) // replaces the previous ones
  assert.deepEqual(listSends(project)[0].images, ['1.jpg'])
  assert.throws(() => putVariants(project, id, [path.join(project, 'send.txt')]), /rejected/)
  assert.throws(() => putVariants(project, '2020-01-01T00-00-00', [image]), /not found/)
})
