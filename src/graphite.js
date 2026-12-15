// Soft pencil (graphite). Pressing harder writes darker; laying the pencil on its side widens the stroke.
// The stroke is stamped as overlapping soft dabs, so darkness and width can change along it.

const clamp = (v) => Math.max(0, Math.min(1, v))

/** How far the pencil is laid down: 0 = held to write, 1 = on its side. Works for a mouse (always 0). */
export function tiltOf(e) {
  const fromVertical = e.altitudeAngle !== undefined ? 90 - (e.altitudeAngle * 180) / Math.PI : Math.hypot(e.tiltX || 0, e.tiltY || 0)
  return clamp((fromVertical - 35) / 30) // a writing grip already leans about 30 degrees
}

const OVERLAP = 6 // dabs covering any spot of the stroke

/** One dab: its radius, and the alpha that builds up to the wanted darkness once dabs overlap. */
export function dab(diameter, opacity, pressure, tilt) {
  const radius = (diameter * (0.8 + 0.4 * pressure) * (1 + 5 * tilt)) / 2
  const darkness = Math.min(0.97, opacity * (0.12 + 0.88 * pressure ** 1.4) * (1 - 0.45 * tilt))
  return { radius, alpha: 1 - (1 - darkness) ** (1 / OVERLAP) }
}

/** Draws on `ctx` as the pencil moves. `box()` gives the area covered, or null. */
export function createGraphite(ctx, color, diameter, opacity) {
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 64
  const s = sprite.getContext('2d')
  const soft = s.createRadialGradient(32, 32, 0, 32, 32, 32)
  soft.addColorStop(0, 'rgba(0,0,0,1)')
  soft.addColorStop(0.55, 'rgba(0,0,0,0.85)')
  soft.addColorStop(1, 'rgba(0,0,0,0)')
  s.fillStyle = soft
  s.fillRect(0, 0, 64, 64)
  s.globalCompositeOperation = 'source-in'
  s.fillStyle = color
  s.fillRect(0, 0, 64, 64)

  let last = null
  let box = null
  let rest = 0 // distance left before the next dab
  const stamp = (x, y, pressure, tilt) => {
    const { radius, alpha } = dab(diameter, opacity, pressure, tilt)
    ctx.globalAlpha = alpha * (0.8 + 0.4 * Math.random()) // uneven, like graphite on paper
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2)
    box = box
      ? [Math.min(box[0], x - radius), Math.min(box[1], y - radius), Math.max(box[2], x + radius), Math.max(box[3], y + radius)]
      : [x - radius, y - radius, x + radius, y + radius]
    return radius
  }
  return {
    to(x, y, pressure, tilt) {
      if (!last) {
        rest = Math.max(0.5, (stamp(x, y, pressure, tilt) * 2) / OVERLAP)
      } else {
        // Dabs are spaced along the whole stroke, not per segment: darkness must not depend on the speed of the hand.
        const distance = Math.hypot(x - last.x, y - last.y)
        let travelled = rest
        while (travelled < distance) {
          const t = travelled / distance
          const radius = stamp(last.x + (x - last.x) * t, last.y + (y - last.y) * t, last.pressure + (pressure - last.pressure) * t, last.tilt + (tilt - last.tilt) * t)
          travelled += Math.max(0.5, (radius * 2) / OVERLAP)
        }
        rest = travelled - distance
      }
      last = { x, y, pressure, tilt }
    },
    box: () => box,
  }
}
