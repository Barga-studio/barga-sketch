// Tool wheel: the tools on the outer ring, the tool's three settings
// (size, opacity, smoothing) on the inner ring, the colour in the centre.

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' }
export const Icon = ({ d, children, size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
    {d && <path d={d} />}
    {children}
  </svg>
)

export const ICONS = {
  selection: 'M5 3.5l14 6.5-6 2.2-2.2 6z',
  freedraw: 'M4 20l1.2-4.4L16.5 4.3a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.4 18.8z M14.5 6.5l3 3',
  graphite: 'M7 15l1-3.600 8-8a1.500 1.500 0 0 1 2.100 0l.500.500a1.500 1.500 0 0 1 0 2.100l-8 8z M4 20.500c2.700-1.600 5.300 1.600 8 0s5.300-1.600 8 0',
  line: 'M6.5 17.5l11-11 M5 19h.01 M19 5h.01',
  rectangle: 'M6 6.5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z',
  ellipse: 'M12 5.5c4.7 0 8.5 2.9 8.5 6.5s-3.8 6.5-8.5 6.5S3.500 15.600 3.500 12 7.300 5.500 12 5.500z',
  text: 'M5 7V4.500h14V7 M12 4.500v15 M9 19.500h6',
  eraser: 'M9 20h11 M5.300 14.300l8.300-8.300a2 2 0 0 1 2.800 0l2.600 2.600a2 2 0 0 1 0 2.800L11.500 19H8.300l-3-3a1.200 1.200 0 0 1 0-1.700z M9 10.500l5 5',
  undo: 'M8 8l-4 4 4 4 M4 12h11a4.500 4.500 0 0 1 0 9h-3',
  redo: 'M16 8l4 4-4 4 M20 12H9a4.500 4.500 0 0 0 0 9h3',
  plus: 'M12 5v14 M5 12h14',
  fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  trash: 'M5 7h14 M10 7V4.500h4V7 M7 7l.800 12.500h8.400L17 7',
  duplicate: 'M9 9h10v10H9z M5 15V5h10',
  wave: 'M3 12c3-6 6-6 9 0s6 6 9 0',
  new: 'M7 3.500h7l4 4V20.500H7z M14 3.500v4h4 M12.500 11v6 M9.500 14h6',
  clock: 'M12 7.500V12l3 2 M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17z',
  forward: 'M5 4h14 M12 20V8.500 M7 13l5-5 5 5',
  backward: 'M5 20h14 M12 4v11.500 M7 11l5 5 5-5',
  lock: 'M8 11V8a4 4 0 0 1 8 0v3 M6.500 11h11v8.500h-11z',
  eye: 'M2.500 12s3.500-6.500 9.500-6.500S21.500 12 21.500 12s-3.500 6.500-9.500 6.500S2.500 12 2.500 12z M12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  eyeClosed: 'M4 4l16 16 M6.500 7.400C4 9.200 2.500 12 2.500 12s3.500 6.500 9.500 6.500c1.600 0 3-.400 4.300-1.100 M10 5.700c.600-.100 1.300-.200 2-.200 6 0 9.500 6.500 9.500 6.500s-.900 1.600-2.500 3.300',
}

const TOOLS = [
  { type: 'freedraw', name: 'Pencil' },
  { type: 'graphite', name: 'Soft pencil' },
  { type: 'line', name: 'Straight line' },
  { type: 'rectangle', name: 'Rectangle' },
  { type: 'ellipse', name: 'Ellipse' },
  { type: 'text', name: 'Text' },
  { type: 'eraser', name: 'Eraser' },
  { type: 'selection', name: 'Select' },
]

// Position on a ring: angle in degrees (0 = right, -90 = top), radius in px from the centre.
const onRing = (angle, radius) => ({
  left: `calc(50% + ${(Math.cos((angle * Math.PI) / 180) * radius).toFixed(1)}px)`,
  top: `calc(50% + ${(Math.sin((angle * Math.PI) / 180) * radius).toFixed(1)}px)`,
})

export function Wheel({ tool, pickTool, size, opacity, smoothing, colors, panel, toggle }) {
  const chip = (id) => ({ 'aria-expanded': panel === id, onClick: () => toggle(id) })
  return (
    <div className="wheel" role="toolbar" aria-label="Tools">
      {TOOLS.map((t, i) => (
        <button
          key={t.type}
          className="wheel__tool"
          style={onRing(-90 + (i * 360) / TOOLS.length, 100)}
          aria-label={t.name}
          aria-pressed={tool === t.type}
          onClick={() => pickTool(t.type)}
        >
          <Icon d={ICONS[t.type]} />
        </button>
      ))}

      <button className="wheel__setting" style={onRing(-90, 52)} aria-label={`Stroke size: ${size}`} {...chip('size')}>
        <span className="wheel__dot" style={{ width: 3 + size * 1.6, height: 3 + size * 1.6 }} />
      </button>
      <button className="wheel__setting" style={onRing(30, 52)} aria-label={`Opacity: ${opacity}%`} {...chip('opacity')}>
        <span className="wheel__value" style={{ opacity: 0.35 + opacity / 154 }}>{opacity}</span>
      </button>
      <button
        className="wheel__setting"
        style={onRing(150, 52)}
        aria-label={`Smoothing: ${smoothing}`}
        disabled={tool !== 'freedraw' && tool !== 'graphite'}
        {...chip('smoothing')}
      >
        <Icon d={ICONS.wave} size={14} />
        <span className="wheel__value">{smoothing}</span>
      </button>

      <button className="wheel__color" aria-label="Colours" {...chip('color')}>
        <span style={{ background: colors.stroke, boxShadow: `0 0 0 3px ${colors.fill === 'transparent' ? 'transparent' : colors.fill}` }} />
      </button>
    </div>
  )
}
