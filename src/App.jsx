import { useEffect, useRef, useState } from 'react'
import { Excalidraw, CaptureUpdateAction, convertToExcalidrawElements, exportToBlob, newElementWith, serializeAsJSON } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import { createStabilizer, finalize, radiusFor } from './smoothing.js'
import { createGraphite, tiltOf } from './graphite.js'
import { reattach } from './labels.js'
import { LAYERS, arrangeLayers } from './layers.js'
import { frameElements, listFrames } from './send.js'
import { chooseSketch } from './sync.js'
import { Wheel, Icon, ICONS } from './Wheel.jsx'

const KEY = 'sketch:current'
const SETTINGS_KEY = 'sketch:settings'
const SYNCED_KEY = 'sketch:synced' // timestamp of the last copy the Mac did receive

// Frames at screen scale: the section is drawn inside.
const FRAMES = [
  { name: 'Desktop', w: 1440, h: 900 },
  { name: 'Tablet', w: 768, h: 1024 },
  { name: 'Mobile', w: 390, h: 844 },
]
const LOGO_FRAME = { name: 'Logo', w: 512, h: 512 } // an artboard, not a screen

const MODES = { sketch: 'Sketch', component: 'Real component', logo: 'Logo' }

const INITIAL_STATE = { currentItemRoughness: 0, currentItemStrokeWidth: 2, currentItemFontFamily: 2 }

// The current sketch is kept on the Mac (/api/sketch); this browser only keeps a backup copy.
const resume = { toSave: false } // must the local copy be sent to the Mac as soon as the app opens?
async function currentSketch() {
  let local = null
  try {
    local = JSON.parse(localStorage.getItem(KEY))
  } catch {}
  const remote = await fetch('/api/sketch').then((r) => (r.ok ? r.json() : null)).catch(() => null)
  let { sketch, toSave, conflict } = chooseSketch(local, remote, Number(localStorage.getItem(SYNCED_KEY)) || undefined)
  if (conflict) {
    // The two sketches have diverged: nobody's work is thrown away without asking.
    const keepLocal = confirm(
      `This device has a drawing the Mac does not have.\n\nOK: keep this device's drawing.\nCancel: use the Mac's (saved ${new Date(remote.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}).`,
    )
    sketch = keepLocal ? local : remote
    toSave = keepLocal
  }
  resume.toSave = toSave
  return { elements: sketch?.elements, files: sketch?.files, appState: INITIAL_STATE }
}

const read = (key, fallback) => {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key)) }
  } catch {
    return fallback
  }
}

// Placeholders ready to place. Texts are edited with a double tap.
const grayZone = (text, width, height) => ({
  type: 'rectangle', width, height,
  backgroundColor: '#dcdcdc', fillStyle: 'solid', strokeColor: '#8a8a8a', strokeStyle: 'dashed', roughness: 0,
  label: { text, strokeColor: '#555555', fontFamily: 2 },
})
const textBlock = (text, fontSize) => ({ type: 'text', text, fontSize, fontFamily: 2, strokeColor: '#1f1f1f' })
const PLACEHOLDERS = {
  Image: grayZone('Image', 400, 300),
  Video: grayZone('Video', 400, 300),
  Logo: grayZone('Logo', 160, 80),
}
const BLOCKS = {
  Eyebrow: textBlock('EYEBROW', 16),
  'Heading 1': textBlock('Heading 1', 64),
  'Heading 2': textBlock('Heading 2', 40),
  Description: textBlock('Description on two or three lines,\nto show the length of the text.', 20),
  Button: {
    type: 'rectangle', width: 200, height: 56, roundness: { type: 3 },
    backgroundColor: '#1f1f1f', fillStyle: 'solid', strokeColor: '#1f1f1f', roughness: 0,
    label: { text: 'Button', strokeColor: '#ffffff', fontSize: 18, fontFamily: 2 },
  },
}

// A variant becomes a light image (JPEG, 1600 px wide at most): the current sketch has to fit in the browser.
const loadImage = (url) =>
  new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, 1600 / img.naturalWidth)
      const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth * scale, height: img.naturalHeight * scale })
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve({ dataURL: canvas.toDataURL('image/jpeg', 0.85), width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => reject(new Error('unreadable image'))
    img.src = url
  })

const when = (date) => new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const toDataURL = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = reject
    r.readAsDataURL(blob)
  })

// Excalidraw exposes neither undo, redo, duplicate nor delete: we send it its own keyboard shortcut.
// shortcut: depends on the shortcuts of Excalidraw 0.18; review on every version bump.
const shortcut = (key, { shift = false, command = true } = {}) =>
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ctrlKey: command, metaKey: command, shiftKey: shift, bubbles: true }),
  )

export default function App() {
  const [api, setApi] = useState(null)
  const [design, setDesign] = useState({ name: '', colors: [], fonts: [] })
  const [status, setStatus] = useState('')

  // What the interface mirrors from Excalidraw's state.
  const [tool, setTool] = useState('selection')
  const [selection, setSelection] = useState(0)
  const [locks, setLocks] = useState(0) // elements locked by hand on the active layer
  const [colors, setColors] = useState({ stroke: '#1e1e1e', fill: 'transparent' })

  // Settings: size and opacity per tool, pencil smoothing, active layer.
  const [settings, setSettings] = useState(() => read(SETTINGS_KEY, { smoothing: 50, layer: 'foreground', hidden: [], tools: {} }))
  // The soft pencil is ours: for Excalidraw it is the pencil (freedraw).
  const shownTool = tool === 'freedraw' && settings.soft ? 'graphite' : tool
  const { size = 2, opacity = 100 } = settings.tools[shownTool] ?? {}
  const current = useRef(settings)
  current.current = settings
  useEffect(() => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)), [settings])

  const [panel, setPanel] = useState(null) // 'size' | 'opacity' | 'smoothing' | 'color' | 'add' | null
  const [target, setTarget] = useState('stroke')
  const toggle = (id) => setPanel((p) => (p === id ? null : id))

  const root = useRef(null)
  const canvas = useRef(null) // layer where the pencil is drawn live
  const currentTool = useRef(tool)
  currentTool.current = tool
  const sendDialog = useRef(null)
  const labelDialog = useRef(null)
  const historyDialog = useRef(null)
  const captureDialog = useRef(null)
  const imageInput = useRef(null)
  const [sends, setSends] = useState([])
  const [zones, setZones] = useState({ frames: [], default: 'all' }) // what the send dialog offers to send
  const [thumbnails, setThumbnails] = useState({}) // preview of each zone, by id
  const ready = sends.filter((s) => s.status === 'variants ready').length
  const saveTimer = useRef(0)
  const lastSaved = useRef(null) // last sketch saved (without its timestamp)
  const [unsaved, setUnsaved] = useState(false)

  useEffect(() => {
    fetch('/api/design').then((r) => r.json()).then(setDesign)
  }, [])

  // The history updates by itself: Claude's variants appear without reloading the page.
  const refresh = () => fetch('/api/sends').then((r) => r.json()).then(setSends).catch(() => {})
  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 15000)
    return () => clearInterval(timer)
  }, [])

  // Touching the drawing closes the open panel.
  useEffect(() => api?.onPointerDown(() => setPanel(null)), [api])

  // On load: the resumed sketch is arranged by layers.
  useEffect(() => {
    if (api) setTimeout(() => arrange(), 300)
  }, [api])

  // Gestures: a two-finger tap undoes, a three-finger tap redoes.
  useEffect(() => {
    const el = root.current
    let gesture = null
    const start = (e) => {
      if (e.touches.length < 2) return
      gesture ??= { t: Date.now(), x: e.touches[0].clientX, y: e.touches[0].clientY, fingers: 0, moved: false }
      gesture.fingers = Math.max(gesture.fingers, e.touches.length)
    }
    const move = (e) => {
      if (gesture && Math.hypot(e.touches[0].clientX - gesture.x, e.touches[0].clientY - gesture.y) > 12) gesture.moved = true
    }
    const end = (e) => {
      if (!gesture || e.touches.length) return
      if (!gesture.moved && Date.now() - gesture.t < 350) shortcut('z', { shift: gesture.fingers >= 3 })
      gesture = null
    }
    const cancel = () => (gesture = null)
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: true })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', cancel)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', cancel)
    }
  }, [])

  function onChange(elements, appState, files) {
    setTool(appState.activeTool.type)
    setSelection(Object.keys(appState.selectedElementIds).length)
    setLocks(elements.filter((el) => !el.isDeleted && el.customData?.manualLock && el.customData.layer === current.current.layer).length)
    setColors((c) =>
      c.stroke === appState.currentItemStrokeColor && c.fill === appState.currentItemBackgroundColor
        ? c
        : { stroke: appState.currentItemStrokeColor, fill: appState.currentItemBackgroundColor },
    )
    // The current sketch is saved on the Mac as soon as it changes (not on every move of the view).
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      const sketch = serializeAsJSON(elements, appState, files, 'local')
      // First pass: this is the sketch as it was just resumed, nothing to save (except a local copy to transfer).
      if (lastSaved.current === null && !resume.toSave) return void (lastSaved.current = sketch)
      if (sketch === lastSaved.current) return
      const stamped = sketch.replace('{', `{"savedAt":${Date.now()},`)
      try {
        localStorage.setItem(KEY, stamped) // backup copy; too small for a sketch loaded with images
      } catch {
        localStorage.removeItem(KEY) // better no copy than an old copy that would look more recent
      }
      const r = await fetch('/api/sketch', { method: 'PUT', body: stamped }).catch(() => null)
      if (r?.ok) {
        lastSaved.current = sketch
        localStorage.setItem(SYNCED_KEY, stamped.match(/"savedAt":(\d+)/)[1])
      }
      setUnsaved(!r?.ok)
    }, 800)
  }

  // Applies corrections [{ id, patch }] (and an optional order) without polluting the undo history.
  function correct(corrections, order) {
    if (!corrections.length && !order) return
    const all = api.getSceneElementsIncludingDeleted()
    const corrected = new Map(all.map((el) => [el.id, corrections.filter((c) => c.id === el.id).reduce((e, c) => newElementWith(e, c.patch), el)]))
    api.updateScene({ elements: (order ?? all.map((el) => el.id)).map((id) => corrected.get(id)), captureUpdate: CaptureUpdateAction.NEVER })
  }

  // Label arrows find their label again, then each element finds its layer again.
  function arrange(layer = current.current.layer, hidden = current.current.hidden) {
    correct(reattach(api.getSceneElements()))
    const { corrections, order } = arrangeLayers(api.getSceneElementsIncludingDeleted(), layer, hidden)
    correct(corrections, order)
  }

  // The pencil does not go through Excalidraw: we draw it ourselves, to smooth the stroke during the gesture.
  // The stylus and the mouse draw; fingers are left to Excalidraw (pan, zoom).
  useEffect(() => {
    if (!api) return
    const el = root.current
    const ctx = canvas.current.getContext('2d')
    let stroke = null

    const draw = () => {
      const { points, pencil, style } = stroke
      ctx.clearRect(0, 0, canvas.current.width, canvas.current.height)
      ctx.beginPath()
      ctx.moveTo(...points[0])
      for (let i = 1; i < points.length - 1; i++) {
        ctx.quadraticCurveTo(...points[i], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2)
      }
      if (points.length > 1) ctx.lineTo(...points.at(-1))
      ctx.lineTo(...pencil) // the "string": on lift, the stroke joins the pencil
      Object.assign(ctx, style)
      ctx.stroke()
    }

    const start = (e) => {
      if (currentTool.current !== 'freedraw' || e.pointerType === 'touch' || e.button !== 0 || e.target.tagName !== 'CANVAS') return
      e.stopPropagation()
      e.preventDefault()
      setPanel(null)
      const state = api.getAppState()
      // A stylus has been used: fingers no longer draw, they move the view.
      if (e.pointerType === 'pen' && !state.penMode) api.updateScene({ appState: { penMode: true, penDetected: true } })
      const rect = canvas.current.getBoundingClientRect()
      const scale = window.devicePixelRatio || 1
      canvas.current.width = rect.width * scale
      canvas.current.height = rect.height * scale
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      const at = (ev) => [ev.clientX - rect.left, ev.clientY - rect.top]
      const stabilizer = createStabilizer(radiusFor(current.current.smoothing))
      stroke = {
        id: e.pointerId, at, stabilizer, pencil: at(e), points: [stabilizer.follow(at(e))],
        style: {
          strokeStyle: state.currentItemStrokeColor, lineWidth: state.currentItemStrokeWidth * state.zoom.value,
          globalAlpha: state.currentItemOpacity / 100, lineCap: 'round', lineJoin: 'round',
        },
      }
      if (current.current.soft) {
        stroke.graphite = createGraphite(ctx, state.currentItemStrokeColor, state.currentItemStrokeWidth * 2 * state.zoom.value, state.currentItemOpacity / 100)
        stroke.pressure = e.pressure || 0.5
        stroke.graphite.to(...stroke.points[0], stroke.pressure, tiltOf(e))
        return
      }
      draw()
    }

    const move = (e) => {
      if (e.pointerId !== stroke?.id) return
      e.stopPropagation()
      const coalesced = e.getCoalescedEvents?.() ?? [] // every point of the stylus, not just one per frame
      for (const ev of coalesced.length ? coalesced : [e]) {
        stroke.pencil = stroke.at(ev)
        const point = stroke.stabilizer.follow(stroke.pencil)
        if (!point) continue
        if (stroke.graphite) stroke.graphite.to(...point, (stroke.pressure = ev.pressure || stroke.pressure), tiltOf(ev))
        else stroke.points.push(point)
      }
      if (!stroke.graphite) draw()
    }

    const end = (e) => {
      if (e.pointerId !== stroke?.id) return
      e.stopPropagation()
      const { graphite } = stroke
      if (graphite && e.type === 'pointerup') {
        graphite.to(...stroke.at(e), stroke.pressure, tiltOf(e))
        placeGraphite(graphite.box())
      }
      ctx.clearRect(0, 0, canvas.current.width, canvas.current.height)
      const points = [...stroke.points, stroke.at(e)]
      stroke = null
      if (!graphite && e.type === 'pointerup') placeStroke(points)
    }

    el.addEventListener('pointerdown', start, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    return () => {
      el.removeEventListener('pointerdown', start, true)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true)
    }
  }, [api])

  // The finished stroke (in screen pixels) becomes an Excalidraw curve: editable point by point,
  // and fillable if it is closed.
  function placeStroke(screenPoints) {
    const state = api.getAppState()
    const zoom = state.zoom.value
    const done = finalize(screenPoints.map(([x, y]) => [x / zoom - state.scrollX, y / zoom - state.scrollY]), 0.75 / zoom)
    if (!done) return
    const [[x0, y0]] = done.points
    const relative = done.points.map(([x, y]) => [x - x0, y - y0])
    const existing = api.getSceneElements()
    const frame = existing.find((el) => el.type === 'frame' && x0 >= el.x && x0 <= el.x + el.width && y0 >= el.y && y0 <= el.y + el.height)
    const [curve] = convertToExcalidrawElements([
      {
        type: 'line', x: x0, y: y0, points: relative,
        width: Math.max(...relative.map((p) => p[0])) - Math.min(...relative.map((p) => p[0])),
        height: Math.max(...relative.map((p) => p[1])) - Math.min(...relative.map((p) => p[1])),
        strokeColor: state.currentItemStrokeColor, backgroundColor: done.closed ? state.currentItemBackgroundColor : 'transparent', fillStyle: 'solid',
        strokeWidth: state.currentItemStrokeWidth, opacity: state.currentItemOpacity, roughness: 0, roundness: { type: 2 },
      },
    ])
    api.updateScene({ elements: [...existing, { ...curve, frameId: frame?.id ?? null }], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    arrange()
  }

  // The finished soft-pencil stroke becomes an image: Excalidraw has no stroke whose darkness varies along it.
  // shortcut: the image keeps the resolution of the zoom it was drawn at (blurry if enlarged a lot), and the eraser
  // removes the whole stroke; move to a vector brush if logos need to be traced from it.
  function placeGraphite([left, top, right, bottom]) {
    const scale = canvas.current.width / canvas.current.getBoundingClientRect().width
    const [x, y] = [Math.max(0, Math.floor(left)), Math.max(0, Math.floor(top))]
    const [w, h] = [Math.ceil(right) - x, Math.ceil(bottom) - y]
    const crop = document.createElement('canvas')
    crop.width = w * scale
    crop.height = h * scale
    crop.getContext('2d').drawImage(canvas.current, x * scale, y * scale, crop.width, crop.height, 0, 0, crop.width, crop.height)
    const state = api.getAppState()
    const zoom = state.zoom.value
    const fileId = `graphite-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    api.addFiles([{ id: fileId, dataURL: crop.toDataURL('image/png'), mimeType: 'image/png', created: Date.now() }])
    const [sx, sy] = [x / zoom - state.scrollX, y / zoom - state.scrollY]
    const existing = api.getSceneElements()
    const frame = existing.find((el) => el.type === 'frame' && sx >= el.x && sx <= el.x + el.width && sy >= el.y && sy <= el.y + el.height)
    const [image] = convertToExcalidrawElements([
      { type: 'image', fileId, status: 'saved', x: sx, y: sy, width: w / zoom, height: h / zoom, customData: { zone: 'Soft pencil' } },
    ])
    api.updateScene({ elements: [...existing, { ...image, frameId: frame?.id ?? null }], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    arrange()
  }

  const afterGesture = () => setTimeout(() => arrange(), 0)

  // Each tool keeps its size and its opacity. Drawing tools stay in hand after a stroke.
  function pickTool(type) {
    const { size = 2, opacity = 100 } = current.current.tools[type] ?? {}
    if (type === 'freedraw' || type === 'graphite') setSettings((s) => ({ ...s, soft: type === 'graphite' }))
    if (type === 'graphite') type = 'freedraw'
    api.setActiveTool({ type, locked: ['freedraw', 'line', 'rectangle', 'ellipse', 'eraser'].includes(type) })
    api.updateScene({ appState: { currentItemStrokeWidth: size, currentItemOpacity: opacity } })
    setPanel(null)
  }

  function updateSelection(patch, appState) {
    const selected = api.getAppState().selectedElementIds
    api.updateScene({
      elements: api.getSceneElements().map((el) => (selected[el.id] ? newElementWith(el, patch) : el)),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
  }

  // A setting applies to the next strokes and to the selection.
  function setSetting(field, value) {
    const [property, currentItem] = field === 'size' ? ['strokeWidth', 'currentItemStrokeWidth'] : ['opacity', 'currentItemOpacity']
    setSettings((s) => ({ ...s, tools: { ...s.tools, [shownTool]: { ...s.tools[shownTool], [field]: value } } }))
    updateSelection({ [property]: value }, { [currentItem]: value })
  }

  const applyColor = (hex) =>
    updateSelection(
      { [target === 'stroke' ? 'strokeColor' : 'backgroundColor']: hex, ...(target === 'fill' && { fillStyle: 'solid' }) },
      { [target === 'stroke' ? 'currentItemStrokeColor' : 'currentItemBackgroundColor']: hex, currentItemFillStyle: 'solid' },
    )

  // Picking a hidden layer shows it again: you do not draw on a layer you cannot see.
  function pickLayer(id) {
    const hidden = current.current.hidden.filter((h) => h !== id)
    setSettings((s) => ({ ...s, layer: id, hidden }))
    api.updateScene({ appState: { selectedElementIds: {} } })
    arrange(id, hidden)
  }

  function toggleHidden(id) {
    const hidden = current.current.hidden.includes(id) ? current.current.hidden.filter((h) => h !== id) : [...current.current.hidden, id]
    setSettings((s) => ({ ...s, hidden }))
    arrange(undefined, hidden)
  }

  // Forward / backward: the selection goes above or below the other elements of its layer.
  function stack(forward) {
    const selected = api.getAppState().selectedElementIds
    const all = api.getSceneElementsIncludingDeleted()
    const moves = (el) => selected[el.id] || selected[el.containerId] // a text follows its container
    const selection = all.filter(moves)
    const rest = all.filter((el) => !moves(el))
    api.updateScene({ elements: forward ? [...rest, ...selection] : [...selection, ...rest], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    arrange() // puts each layer back in its place: the element does not leave its own
  }

  // Manual lock: the element no longer moves and can no longer be selected, until "Unlock".
  function lock(on) {
    const selected = api.getAppState().selectedElementIds
    correct(
      api
        .getSceneElements()
        .filter((el) => (on ? selected[el.id] : el.customData?.manualLock && el.customData.layer === current.current.layer))
        .map((el) => ({ id: el.id, patch: { customData: { ...el.customData, manualLock: on || undefined } } })),
    )
    if (on) api.updateScene({ appState: { selectedElementIds: {} } })
    arrange()
  }

  // Places a frame to the right of what is already drawn, then fits the view to it.
  function addFrame({ name, w, h }) {
    const existing = api.getSceneElements()
    const x = existing.length ? Math.max(...existing.map((el) => el.x + el.width)) + 120 : 1 // 1 and not 0: Excalidraw ignores a zero position
    const [frame] = convertToExcalidrawElements([{ type: 'frame', name: `${name} ${w}`, children: [], x, y: 1, width: w, height: h }])
    api.updateScene({ elements: [...existing, frame], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    api.scrollToContent(frame, { fitToViewport: true, viewportZoomFactor: 0.85 })
    arrange()
    setPanel(null)
  }

  // Places a placeholder at the centre of the view (and attaches it to the frame found there).
  function addZone(name, skeleton, extra = () => []) {
    const { scrollX, scrollY, zoom, width, height } = api.getAppState()
    const cx = width / 2 / zoom.value - scrollX
    const cy = height / 2 / zoom.value - scrollY
    const existing = api.getSceneElements()
    const frame = existing.find((el) => el.type === 'frame' && cx >= el.x && cx <= el.x + el.width && cy >= el.y && cy <= el.y + el.height)
    const x = cx - (skeleton.width ?? 300) / 2
    const y = cy - (skeleton.height ?? 40) / 2
    const zone = convertToExcalidrawElements([
      // customData.zone is read by Claude in the scene: it is a named placeholder, not a free shape
      { ...skeleton, x, y, customData: { zone: name } },
      ...extra(x, y),
    ]).map((el, i, all) => ({
      ...el,
      frameId: frame?.id ?? null,
      // A label's arrow remembers its label, to be stuck back onto it (see labels.js).
      ...(el.type === 'arrow' && {
        customData: { ...el.customData, label: all[0].id },
        // Excalidraw requires the first point of an arrow to be (0, 0); binding to the label shifted it.
        x: el.x + el.points[0][0],
        y: el.y + el.points[0][1],
        points: el.points.map(([px, py]) => [px - el.points[0][0], py - el.points[0][1]]),
      }),
    }))
    api.setActiveTool({ type: 'selection' })
    api.updateScene({
      elements: [...existing, ...zone],
      appState: { selectedElementIds: { [zone[0].id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
    arrange() // the element's layer; a label and its arrow leave the frame they were just placed in
    setPanel(null)
  }

  // Label: a yellow note addressed to Claude. It is not design, it is an instruction placed where it applies.
  function addLabel(e) {
    e.preventDefault()
    const text = new FormData(e.target).get('text').trim()
    if (!text) return
    addZone('Label', {
      type: 'rectangle', width: 280, height: 80, roundness: { type: 3 },
      backgroundColor: '#ffe066', fillStyle: 'solid', strokeColor: '#b38600', roughness: 0,
      label: { text, strokeColor: '#3f3f3f', fontSize: 18, fontFamily: 2, textAlign: 'left' },
      id: 'label',
    }, (x, y) => [
      // Arrow bound to the label: its tip is dragged to the targeted element (it binds there too).
      {
        type: 'arrow', x, y: y + 40, points: [[0, 0], [-130, 70]], start: { id: 'label' },
        strokeColor: '#b38600', strokeWidth: 2, roughness: 0, customData: { zone: 'Label arrow' },
      },
    ])
    e.target.reset()
    labelDialog.current.close()
  }

  // Resumes the sketch of an earlier send in place of the current drawing.
  async function reopen(send) {
    if (api.getSceneElements().length && !confirm('Replace the current drawing with this sketch?')) return
    const { elements, files } = await fetch(`/api/sends/${send.id}/scene.excalidraw`).then((r) => r.json())
    api.addFiles(Object.values(files ?? {}))
    api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    arrange()
    api.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9 })
    historyDialog.current.close()
  }

  // Places an image on the Background layer, to the right of the drawing, to draw and annotate over it.
  // `displayWidth`: on-screen width of what the image shows (a 1440 capture stays at 1440).
  async function addImage(url, fileId, customData, displayWidth) {
    const { dataURL, width: naturalWidth, height: naturalHeight } = await loadImage(url)
    const width = displayWidth ?? naturalWidth
    api.addFiles([{ id: fileId, dataURL, mimeType: 'image/jpeg', created: Date.now() }])
    const existing = api.getSceneElements()
    const x = existing.length ? Math.max(...existing.map((el) => el.x + el.width)) + 120 : 1
    const [image] = convertToExcalidrawElements([
      { type: 'image', fileId, status: 'saved', x, y: 1, width, height: (naturalHeight * width) / naturalWidth, customData: { ...customData, layer: 'background' } },
    ])
    api.updateScene({ elements: [...existing, image], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    // You draw above the image, not on its layer: it stays in place, locked.
    if (current.current.layer === 'background') pickLayer('foreground')
    else arrange()
    // Fits the view to the image's width; a whole page, too tall, is shown from its top.
    const view = api.getAppState()
    const zoom = Math.min(1, (view.width * 0.8) / image.width)
    const overflows = image.height * zoom > view.height * 0.9
    api.updateScene({
      appState: {
        zoom: { value: zoom },
        scrollX: view.width / (2 * zoom) - (image.x + image.width / 2),
        scrollY: overflows ? 90 / zoom - image.y : view.height / (2 * zoom) - (image.y + image.height / 2),
      },
    })
  }

  // customData.overVariant: Claude knows which variant this sketch is a correction of.
  async function drawOver(send, image) {
    await addImage(`/api/sends/${send.id}/variants/${image}`, `${send.id}-${image}`, { zone: 'Variant', overVariant: { send: send.id, image } })
    historyDialog.current.close()
  }

  // Capture of a page of the site, to scale: start from what exists to draw what must change.
  async function capture(e) {
    e.preventDefault()
    const { path, width } = Object.fromEntries(new FormData(e.target))
    setStatus('Capturing, about ten seconds…')
    try {
      const r = await fetch(`/api/capture?path=${encodeURIComponent(path)}&width=${width}`)
      if (!r.ok) throw new Error((await r.json()).error)
      const url = URL.createObjectURL(await r.blob())
      // customData.capture: Claude knows which page and which screen width are under the drawing
      await addImage(url, `capture-${Date.now()}`, { zone: 'Site capture', capture: { path, width: Number(width) } }, Number(width))
      URL.revokeObjectURL(url)
      captureDialog.current.close()
    } catch (err) {
      setStatus(`Capture failed: ${err.message}`)
    }
  }

  // An image from the iPad (photo, screenshot): same treatment, on the Background layer.
  async function importImage(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    const url = URL.createObjectURL(file)
    await addImage(url, `image-${Date.now()}`, { zone: 'Imported image' }).catch((err) => alert(`Unreadable image: ${err.message}`))
    URL.revokeObjectURL(url)
  }

  async function pick(send, image) {
    const r = await fetch(`/api/sends/${send.id}/pick`, { method: 'POST', body: JSON.stringify({ image }) })
    if (r.ok) refresh()
  }

  // Blank page. Sketches already sent stay in History, and "Undo" brings back the erased drawing.
  function newSketch() {
    setPanel(null)
    if (!api.getSceneElements().length) return
    if (!confirm('Start a new sketch?\n\nThe current drawing will be erased. Sketches already sent stay in History.')) return
    api.updateScene({ elements: [], appState: { selectedElementIds: {} }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    api.updateScene({ appState: { zoom: { value: 1 }, scrollX: 0, scrollY: 0 } })
  }

  function openSend() {
    const { scrollX, scrollY, zoom, width, height } = api.getAppState()
    setZones(listFrames(api.getSceneElements(), width / 2 / zoom.value - scrollX, height / 2 / zoom.value - scrollY))
    setPanel(null)
    setStatus('')
    sendDialog.current.showModal()
    previewZones()
  }

  // A small preview of each zone, to choose by sight rather than by name.
  async function previewZones() {
    const elements = api.getSceneElements()
    const files = api.getFiles()
    const appState = { ...api.getAppState(), exportBackground: true }
    const fresh = {}
    for (const id of [...elements.filter((el) => el.type === 'frame').map((el) => el.id), 'all']) {
      const part = id === 'all' ? elements : frameElements(elements, id)
      if (!part.length) continue
      const blob = await exportToBlob({ elements: part, appState, files, mimeType: 'image/jpeg', quality: 0.7, maxWidthOrHeight: 360 }).catch(() => null)
      if (blob) fresh[id] = URL.createObjectURL(blob)
    }
    setThumbnails((old) => (Object.values(old).forEach(URL.revokeObjectURL), fresh))
  }

  async function submitSend(e) {
    e.preventDefault()
    const { zone, ...fields } = Object.fromEntries(new FormData(e.target))
    // A single frame, with the labels about it, or the whole drawing.
    const elements = zone === 'all' ? api.getSceneElements() : frameElements(api.getSceneElements(), zone)
    if (elements.length <= (zone === 'all' ? 0 : 1)) return setStatus(zone === 'all' ? 'The sketch is empty.' : 'This frame is empty.')
    setStatus('Sending…')
    try {
      const appState = api.getAppState()
      const files = api.getFiles()
      const blob = await exportToBlob({ elements, appState: { ...appState, exportBackground: true }, files, mimeType: 'image/png' })
      const r = await fetch('/api/send', {
        method: 'POST',
        body: JSON.stringify({
          ...fields,
          frame: zones.frames.find((f) => f.id === zone)?.name,
          png: await toDataURL(blob),
          scene: serializeAsJSON(elements, appState, files, 'local'),
          overVariant: elements.find((el) => el.customData?.overVariant)?.customData.overVariant,
        }),
      })
      if (!r.ok) throw new Error((await r.json()).error)
      setStatus('Sent to Claude.')
      refresh()
      setTimeout(() => sendDialog.current.close(), 900)
    } catch (err) {
      setStatus(`Send failed: ${err.message}`)
    }
  }

  const slider = (title, value, min, max, step, onValue, help) => (
    <label className="panel__slider">
      <span>
        {title} <output>{value}</output>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onValue(Number(e.target.value))} />
      {help && <small>{help}</small>}
    </label>
  )

  const palette = [
    ...design.colors,
    { name: 'black', hex: '#1e1e1e' },
    { name: 'white', hex: '#ffffff' },
    ...(target === 'fill' ? [{ name: 'no fill', hex: 'transparent' }] : []),
  ]

  return (
    <div className="sketch" ref={root}>
      <canvas ref={canvas} className="live-stroke" />
      <Excalidraw excalidrawAPI={setApi} langCode="en" initialData={currentSketch} handleKeyboardGlobally onChange={onChange} onPointerUp={afterGesture} />

      {api && (
        <>
          <Wheel
            tool={shownTool}
            pickTool={pickTool}
            size={size}
            opacity={opacity}
            smoothing={settings.smoothing}
            colors={colors}
            panel={panel}
            toggle={toggle}
          />

          {['size', 'opacity', 'smoothing', 'color'].includes(panel) && (
            <div className="panel panel--wheel">
              {panel === 'size' && slider('Stroke size', size, 1, 12, 1, (v) => setSetting('size', v))}
              {panel === 'opacity' && slider('Opacity', opacity, 10, 100, 5, (v) => setSetting('opacity', v))}
              {panel === 'smoothing' &&
                slider('Smoothing', settings.smoothing, 0, 100, 5, (v) => setSettings((s) => ({ ...s, smoothing: v })), '0: your raw stroke · 100: a straight line')}
              {panel === 'color' && (
                <>
                  <div className="segments" role="group" aria-label="Colour applies to">
                    {[['stroke', 'Stroke'], ['fill', 'Fill']].map(([id, name]) => (
                      <button key={id} aria-pressed={target === id} onClick={() => setTarget(id)}>{name}</button>
                    ))}
                  </div>
                  <div className="swatches">
                    {palette.map((c) => (
                      <button
                        key={c.name}
                        className="swatch"
                        style={{ '--c': c.hex }}
                        data-empty={c.hex === 'transparent' || undefined}
                        aria-label={c.name}
                        aria-pressed={colors[target] === c.hex}
                        onClick={() => applyColor(c.hex)}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="bar bar--actions">
            <button className="bar__icon" aria-label="Undo" onClick={() => shortcut('z')}><Icon d={ICONS.undo} /></button>
            <button className="bar__icon" aria-label="Redo" onClick={() => shortcut('z', { shift: true })}><Icon d={ICONS.redo} /></button>
            <span className="bar__sep" />
            <button className="bar__icon" aria-label="New sketch" onClick={newSketch}><Icon d={ICONS.new} /></button>
            <button
              className="bar__icon bar__history"
              aria-label={ready ? `History: ${ready} send${ready > 1 ? 's' : ''} with variants to see` : 'History'}
              onClick={() => (setPanel(null), refresh(), historyDialog.current.showModal())}
            >
              <Icon d={ICONS.clock} />
              {ready > 0 && <span className="bar__badge">{ready}</span>}
            </button>
            <button className="bar__text" aria-expanded={panel === 'add'} onClick={() => toggle('add')}>
              <Icon d={ICONS.plus} size={18} /> Add
            </button>
            <button className="bar__text bar__label" onClick={() => (setPanel(null), labelDialog.current.showModal())}>Label</button>
            <button className="bar__text bar__send" onClick={openSend}>Send</button>
          </div>

          {unsaved && <p className="unsaved" role="status">Drawing not saved on the Mac: Barga Sketch is not responding.</p>}

          {panel === 'add' && (
            <div className="panel panel--add">
              <h3>Frame</h3>
              <div className="panel__list">
                {FRAMES.map((f) => (
                  <button key={f.name} onClick={() => addFrame(f)}>{f.name} <small>{f.w} × {f.h}</small></button>
                ))}
                <button onClick={() => addFrame(LOGO_FRAME)}>Logo <small>{LOGO_FRAME.w} × {LOGO_FRAME.h}</small></button>
              </div>
              <h3>Placeholder</h3>
              <div className="panel__list">
                {Object.entries(PLACEHOLDERS).map(([name, skeleton]) => (
                  <button key={name} onClick={() => addZone(name, skeleton)}>{name}</button>
                ))}
              </div>
              <h3>Image to draw over</h3>
              <div className="panel__list">
                <button onClick={() => (setPanel(null), setStatus(''), captureDialog.current.showModal())}>Capture a page of the site</button>
                <button onClick={() => (setPanel(null), imageInput.current.click())}>Image from the iPad</button>
              </div>
              <h3>Text</h3>
              <div className="panel__list">
                {Object.entries(BLOCKS).map(([name, skeleton]) => (
                  <button key={name} onClick={() => addZone(name, skeleton)}>{name}</button>
                ))}
              </div>
            </div>
          )}

          <div className="bar bar--layers">
            <div className="layers" role="group" aria-label="Layers">
              {LAYERS.map((l) => {
                const active = settings.layer === l.id
                const hidden = !active && settings.hidden.includes(l.id)
                return (
                  <div key={l.id} className="layer" data-active={active || undefined} data-hidden={hidden || undefined}>
                    <button className="layer__name" aria-pressed={active} aria-label={`Draw on the ${l.name} layer`} onClick={() => pickLayer(l.id)}>{l.name}</button>
                    <button
                      className="layer__eye"
                      aria-label={hidden ? `Show the ${l.name} layer` : `Hide the ${l.name} layer`}
                      aria-pressed={hidden}
                      disabled={active}
                      onClick={() => toggleHidden(l.id)}
                    >
                      <Icon d={hidden ? ICONS.eyeClosed : ICONS.eye} size={18} />
                    </button>
                  </div>
                )
              })}
            </div>
            <span className="bar__sep" />
            <button className="bar__icon" aria-label="Fit drawing to view" onClick={() => api.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9 })}>
              <Icon d={ICONS.fit} />
            </button>
          </div>

          {selection === 0 && locks > 0 && (
            <div className="bar bar--selection">
              <button className="bar__text" onClick={() => lock(false)}>
                <Icon d={ICONS.lock} size={18} /> Unlock {locks > 1 ? `${locks} elements` : 'element'}
              </button>
            </div>
          )}

          {selection > 0 && (
            <div className="bar bar--selection">
              <button className="bar__text" onClick={() => stack(true)}><Icon d={ICONS.forward} size={18} /> Bring forward</button>
              <button className="bar__text" onClick={() => stack(false)}><Icon d={ICONS.backward} size={18} /> Send backward</button>
              <button className="bar__text" onClick={() => lock(true)}><Icon d={ICONS.lock} size={18} /> Lock</button>
              <span className="bar__sep" />
              <button className="bar__text" onClick={() => shortcut('d')}><Icon d={ICONS.duplicate} size={18} /> Duplicate</button>
              <button className="bar__text" onClick={() => shortcut('Delete', { command: false })}><Icon d={ICONS.trash} size={18} /> Delete</button>
            </div>
          )}
        </>
      )}

      <dialog ref={historyDialog} className="dialog dialog--history">
        <header className="history__head">
          <h2>History</h2>
          <button className="history__close" onClick={() => historyDialog.current.close()}>Close</button>
        </header>
        {sends.length === 0 && <p className="history__empty">Nothing sent yet. Draw, then tap Send: the sketch will appear here, with Claude's variants.</p>}
        {sends.map((send) => (
          <article key={send.id} className="send">
            <header>
              <h3>{send.component || MODES[send.mode] || MODES.sketch}</h3>
              <span className="send__status" data-status={send.status}>{send.status}</span>
              <small>
                {when(send.date)} · {(MODES[send.mode] || MODES.sketch).toLowerCase()}
                {send.overVariant && ' · correction of a variant'}
              </small>
            </header>
            {send.note && <p className="send__note">{send.note}</p>}
            <div className="send__images">
              <figure>
                <img src={`/api/sends/${send.id}/sketch.png`} alt="Your sketch" loading="lazy" />
                <figcaption>Your sketch</figcaption>
                <button onClick={() => reopen(send)}>Reopen</button>
              </figure>
              {send.images.map((image, i) => (
                <figure key={image} data-picked={send.picked === image || undefined}>
                  <img src={`/api/sends/${send.id}/variants/${image}`} alt={`Variant ${i + 1}`} loading="lazy" />
                  <figcaption>Variant {i + 1}{send.picked === image && ' · picked'}</figcaption>
                  <button onClick={() => drawOver(send, image)}>Draw over it</button>
                  <button aria-pressed={send.picked === image} onClick={() => pick(send, send.picked === image ? null : image)}>
                    {send.picked === image ? 'Unpick' : 'Pick'}
                  </button>
                </figure>
              ))}
              {send.images.length === 0 && <p className="send__waiting">Claude has not added a variant yet.</p>}
            </div>
          </article>
        ))}
      </dialog>

      <input ref={imageInput} type="file" accept="image/*" hidden onChange={importImage} />

      <dialog ref={captureDialog} className="dialog">
        <form onSubmit={capture}>
          <h2>Capture a page of the site</h2>
          <label>
            Page
            <input type="text" name="path" defaultValue="/" placeholder="/services" autoCapitalize="none" autoCorrect="off" spellCheck="false" />
          </label>
          <fieldset>
            <legend>Screen width</legend>
            {FRAMES.map((f, i) => (
              <label key={f.name}><input type="radio" name="width" value={f.w} defaultChecked={i === 0} /> {f.name} · {f.w} px</label>
            ))}
          </fieldset>
          <p className="status" role="status">{status}</p>
          <div className="actions">
            <button type="button" onClick={() => captureDialog.current.close()}>Cancel</button>
            <button type="submit" className="primary">Capture</button>
          </div>
        </form>
      </dialog>

      <dialog ref={labelDialog} className="dialog">
        <form onSubmit={addLabel}>
          <h2>Label for Claude</h2>
          <label>
            What you want here
            <textarea name="text" rows="4" autoFocus placeholder="E.g. the photo slides to the left on scroll" />
          </label>
          <div className="actions">
            <button type="button" onClick={() => labelDialog.current.close()}>Cancel</button>
            <button type="submit" className="primary">Add label</button>
          </div>
        </form>
      </dialog>

      <dialog ref={sendDialog} className="dialog">
        <form onSubmit={submitSend}>
          <h2>Send to Claude{design.name && ` · ${design.name}`}</h2>
          <fieldset className="zones" key={zones.default + zones.frames.length}>
            <legend>Area to send</legend>
            {[...zones.frames, { id: 'all', name: 'Whole drawing' }].map((z) => (
              <label key={z.id} className="zone">
                <input type="radio" name="zone" value={z.id} defaultChecked={z.id === zones.default} />
                <span className="zone__preview">{thumbnails[z.id] && <img src={thumbnails[z.id]} alt="" />}</span>
                <span className="zone__name">{z.name}</span>
              </label>
            ))}
            {zones.frames.length > 0 && <small>A frame is sent with its labels, without the rest of the drawing.</small>}
          </fieldset>
          <fieldset>
            <legend>What you are sending</legend>
            <label><input type="radio" name="mode" value="sketch" defaultChecked /> Sketch: Claude proposes variants</label>
            <label><input type="radio" name="mode" value="component" /> Real component: Claude builds it properly</label>
            <label><input type="radio" name="mode" value="logo" /> Logo: Claude proposes marks</label>
          </fieldset>
          <label>Number of versions <input type="number" name="variants" min="1" max="6" defaultValue="3" inputMode="numeric" /></label>
          <label>Target component <input type="text" name="component" placeholder="hero, service card…" /></label>
          <label>Note <textarea name="note" rows="3" placeholder="What the drawing does not say" /></label>
          <p className="status" role="status">{status}</p>
          <div className="actions">
            <button type="button" onClick={() => sendDialog.current.close()}>Cancel</button>
            <button type="submit" className="primary">Send</button>
          </div>
        </form>
      </dialog>
    </div>
  )
}
