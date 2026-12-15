// Live pencil smoothing. The brush is held at the end of a "string": it only follows the pencil
// once the pencil moves more than one radius away, so jitters smaller than the string
// vanish while drawing. 0 = no string (raw stroke), 100 = infinite string (a straight line).

/** Length of the string, in screen pixels, for a smoothing of 0 to 100. */
export const radiusFor = (smoothing) => (smoothing >= 100 ? Infinity : (smoothing / 100) ** 1.6 * 80)

export function createStabilizer(radius) {
  let brush = null
  return {
    /** Returns the new position of the brush, or null if it has not moved. */
    follow([x, y]) {
      if (!brush || radius === 0) return (brush = [x, y])
      const dx = x - brush[0]
      const dy = y - brush[1]
      const d = Math.hypot(dx, dy)
      if (d <= radius) return null
      const k = (d - radius) / d
      return (brush = [brush[0] + dx * k, brush[1] + dy * k])
    },
  }
}

const distanceToSegment = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

// Removes the points that add nothing (Ramer-Douglas-Peucker), without changing the visible shape.
function simplify(points, tolerance) {
  if (points.length < 3) return points
  let worst = 0
  let index = 0
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], points[0], points.at(-1))
    if (d > worst) [worst, index] = [d, i]
  }
  if (worst <= tolerance) return [points[0], points.at(-1)]
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)]
}

/**
 * Prepares the finished stroke for Excalidraw: thins out the points, and closes the stroke if it comes back near
 * its start (a closed shape can be filled). Returns null for a simple tap with no stroke.
 */
export function finalize(points, tolerance) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const diagonal = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  if (points.length < 2 || diagonal < tolerance * 3) return null
  const closed = points.length > 3 && Math.hypot(points.at(-1)[0] - points[0][0], points.at(-1)[1] - points[0][1]) < Math.max(tolerance * 20, diagonal * 0.12)
  const light = simplify(points, tolerance)
  return { points: closed ? [...light.slice(0, -1), light[0]] : light, closed }
}
