// A label's arrow does not live alone: its start stays stuck to the edge of the
// label, only its tip is placed freely. If the whole arrow is moved,
// only the new position of the tip is kept.
// Returns the corrections to apply: [{ id, patch }].
export function reattach(elements) {
  const byId = new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]))
  const corrections = []
  // A label, its text and its arrow never belong to a frame: otherwise the frame clips them at its edge.
  for (const el of byId.values()) {
    const isLabel = (e) => e?.customData?.zone === 'Label'
    if (el.frameId && (isLabel(el) || el.customData?.label || isLabel(byId.get(el.containerId)))) {
      corrections.push({ id: el.id, patch: { frameId: null } })
    }
  }
  for (const arrow of byId.values()) {
    const labelId = arrow.customData?.label
    if (arrow.type !== 'arrow' || !labelId) continue
    const label = byId.get(labelId)
    if (!label) {
      corrections.push({ id: arrow.id, patch: { isDeleted: true } }) // label deleted: its arrow goes with it
      continue
    }
    const cx = label.x + label.width / 2
    const cy = label.y + label.height / 2
    const [px, py] = arrow.points.at(-1)
    const tip = [arrow.x + px, arrow.y + py]
    const dx = tip[0] - cx
    const dy = tip[1] - cy
    // Start: where the centre → tip line leaves the label, 4 px further.
    const t = Math.min(dx ? (label.width / 2 + 4) / Math.abs(dx) : Infinity, dy ? (label.height / 2 + 4) / Math.abs(dy) : Infinity)
    if (!(t < 1)) continue // tip placed on the label itself: touch nothing
    const start = [cx + dx * t, cy + dy * t]
    const bound = arrow.startBinding?.elementId === labelId
    if (bound && arrow.points.length === 2 && Math.hypot(arrow.x - start[0], arrow.y - start[1]) < 1) continue
    corrections.push({
      id: arrow.id,
      patch: {
        x: start[0], y: start[1],
        points: [[0, 0], [tip[0] - start[0], tip[1] - start[1]]],
        width: Math.abs(tip[0] - start[0]), height: Math.abs(tip[1] - start[1]),
        startBinding: { elementId: labelId, focus: 0, gap: 4 },
      },
    })
    if (!label.boundElements?.some((b) => b.id === arrow.id)) {
      corrections.push({ id: labelId, patch: { boundElements: [...(label.boundElements ?? []), { id: arrow.id, type: 'arrow' }] } })
    }
  }
  return corrections
}
