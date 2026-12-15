// What goes out when only one frame is sent: the frame, what it contains, and the labels about it
// (placed inside, or whose arrow points inside), with their text and their arrow.
export function frameElements(elements, frameId) {
  const frame = elements.find((el) => el.id === frameId)
  if (!frame) return elements
  const inside = (x, y) => x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height
  const kept = new Set([frameId])
  for (const el of elements) if (el.frameId === frameId) kept.add(el.id)
  for (const el of elements) {
    if (el.customData?.zone === 'Label' && inside(el.x + el.width / 2, el.y + el.height / 2)) kept.add(el.id)
    if (el.customData?.label) {
      const [px, py] = el.points.at(-1)
      if (inside(el.x + px, el.y + py)) kept.add(el.customData.label) // the arrow's tip designates this frame
    }
  }
  for (const el of elements) if (kept.has(el.customData?.label) || kept.has(el.containerId)) kept.add(el.id)
  return elements.filter((el) => kept.has(el.id))
}

/** The frames of the drawing, named unambiguously, and the one at the centre of the view (or the first). */
export function listFrames(elements, cx, cy) {
  const frames = elements.filter((el) => el.type === 'frame' && !el.isDeleted)
  const names = frames.map((f) => f.name || 'Frame')
  const list = frames.map((f, i) => {
    const rank = names.slice(0, i + 1).filter((n) => n === names[i]).length
    return { id: f.id, name: names.filter((n) => n === names[i]).length > 1 ? `${names[i]} (${rank})` : names[i] }
  })
  const centred = frames.find((f) => cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height)
  return { frames: list, default: (centred ?? frames[0])?.id ?? 'all' }
}
