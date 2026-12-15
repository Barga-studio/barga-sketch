// Three fixed layers. You draw on the active layer; the others stay visible but locked,
// and always stack in this order. Labels live on "Notes" and always stay movable.
// A layer can be hidden, and an element locked by hand (customData.manualLock).
export const LAYERS = [
  { id: 'background', name: 'Background' },
  { id: 'foreground', name: 'Foreground' },
  { id: 'notes', name: 'Notes' },
]
const RANK = { background: 0, foreground: 1, notes: 2 }

/** Returns the corrections [{ id, patch }] and the new order of the ids (or null if it does not change). */
export function arrangeLayers(elements, active, hidden = []) {
  const byId = new Map(elements.map((el) => [el.id, el]))
  const isLabel = (el) =>
    el.customData?.zone === 'Label' || !!el.customData?.label || byId.get(el.containerId)?.customData?.zone === 'Label'
  const layerOf = (el) => {
    if (el.type === 'frame') return null // a frame is on no layer
    if (isLabel(el)) return 'notes'
    const container = byId.get(el.containerId)
    return container ? layerOf(container) : (el.customData?.layer ?? active) // no layer: it has just been drawn
  }
  const corrections = []
  const ranks = new Map()
  for (const el of elements) {
    const layer = layerOf(el)
    ranks.set(el.id, layer ? RANK[layer] : -1)
    if (!layer || el.isDeleted) continue
    const patch = {}
    const data = { ...el.customData }
    if (data.layer !== layer) patch.customData = Object.assign(data, { layer })
    // Hidden layer: Excalidraw cannot hide an element, so we make it transparent and remember its opacity.
    // The layer being drawn on cannot be hidden.
    const isHidden = hidden.includes(layer) && layer !== active
    if (isHidden && data.opacityBefore === undefined) {
      patch.customData = Object.assign(data, { opacityBefore: el.opacity ?? 100 })
      patch.opacity = 0
    } else if (!isHidden && data.opacityBefore !== undefined) {
      patch.opacity = data.opacityBefore
      delete data.opacityBefore
      patch.customData = data
    }
    const locked = isHidden || !!data.manualLock || (layer !== active && !isLabel(el))
    if (!!el.locked !== locked) patch.locked = locked
    if (Object.keys(patch).length) corrections.push({ id: el.id, patch })
  }
  const order = [...elements].sort((a, b) => ranks.get(a.id) - ranks.get(b.id)) // stable sort: the order within a layer is kept
  return { corrections, order: order.some((el, i) => el !== elements[i]) ? order.map((el) => el.id) : null }
}
