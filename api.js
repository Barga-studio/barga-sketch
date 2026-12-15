import fs from 'node:fs'
import path from 'node:path'

// Reads the frontmatter of a DESIGN.md: name, colors (key: "#hex"), fonts (fontFamily).
// shortcut: regex reading, not a real YAML parser; replace it if a project stores its colors differently.
export function readDesign(md) {
  const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? ''
  return {
    name: fm.match(/^name:\s*"?(.+?)"?\s*$/m)?.[1] ?? '',
    colors: [...fm.matchAll(/^\s+([\w-]+):\s*"?(#[0-9a-fA-F]{3,8})"?\s*$/gm)].map(([, name, hex]) => ({ name, hex })),
    fonts: [...fm.matchAll(/fontFamily:\s*"?([^"\n]+?)"?\s*$/gm)].map((m) => m[1]),
  }
}

const sendsFolder = (project) => path.join(project, 'design', 'sketch', 'sends')
const ID = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d$/
const IMAGE = /^[\w-]+\.(png|jpe?g|webp)$/i
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.excalidraw': 'application/json' }

/**
 * The project's sends, newest first, with their variants.
 * Claude answers a send by putting images in <send>/variants/ (1.jpg, 2.jpg… in the wanted order):
 * their presence is enough to move the send to "variants ready", without touching send.json.
 */
export function listSends(project) {
  const root = sendsFolder(project)
  if (!fs.existsSync(root)) return []
  return fs
    .readdirSync(root)
    .filter((id) => ID.test(id) && fs.existsSync(path.join(root, id, 'send.json')))
    .sort()
    .reverse()
    .map((id) => {
      const { status, ...send } = JSON.parse(fs.readFileSync(path.join(root, id, 'send.json'), 'utf8'))
      const folder = path.join(root, id, 'variants')
      const images = fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => IMAGE.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : []
      const picked = images.includes(send.picked) ? send.picked : null
      return { ...send, id, images, picked, status: picked ? 'picked' : images.length ? 'variants ready' : 'sent' }
    })
}

/**
 * The oldest send still waiting for an answer (no variants, not claimed), or null.
 * `claim` marks it as claimed: it is returned only once, even if the agent takes a while to answer.
 */
export function pendingSend(project, claim = false) {
  const send = listSends(project).reverse().find((s) => s.status === 'sent' && !s.claimedAt)
  if (!send) return null
  const folder = path.join(sendsFolder(project), send.id)
  if (claim) {
    const record = path.join(folder, 'send.json')
    fs.writeFileSync(record, JSON.stringify({ ...JSON.parse(fs.readFileSync(record, 'utf8')), claimedAt: new Date().toISOString() }, null, 2))
  }
  return { ...send, folder }
}

/** Puts the variant images of a send in place (1.jpg, 2.png… in the given order); replaces the previous ones. */
export function putVariants(project, id, images) {
  if (!ID.test(id) || !fs.existsSync(path.join(sendsFolder(project), id, 'send.json'))) throw new Error(`send not found: ${id}`)
  if (!images.length) throw new Error('no image')
  for (const image of images) {
    if (!IMAGE.test(`x${path.extname(image)}`)) throw new Error(`image rejected (png, jpg or webp): ${image}`)
    if (!fs.existsSync(image)) throw new Error(`image not found: ${image}`)
  }
  const folder = path.join(sendsFolder(project), id, 'variants')
  fs.rmSync(folder, { recursive: true, force: true })
  fs.mkdirSync(folder, { recursive: true })
  return images.map((image, i) => {
    const name = `${i + 1}${path.extname(image).toLowerCase()}`
    fs.copyFileSync(image, path.join(folder, name))
    return name
  })
}

/** Path of a send file served to Barga Sketch (sketch, scene, variant), or null if it is not allowed. */
export function sendFile(project, id, ...rest) {
  const name = rest.join('/')
  const allowed = name === 'sketch.png' || name === 'scene.excalidraw' || (rest.length === 2 && rest[0] === 'variants' && IMAGE.test(rest[1]))
  if (!ID.test(id) || !allowed) return null
  const file = path.join(sendsFolder(project), id, ...rest)
  return fs.existsSync(file) ? file : null
}

/** Picks a variant (or none, with null). */
export function pickVariant(project, id, image) {
  if (image !== null && !sendFile(project, id, 'variants', String(image))) throw new Error('variant not found')
  if (!ID.test(id)) throw new Error('send not found')
  const record = path.join(sendsFolder(project), id, 'send.json')
  const send = { ...JSON.parse(fs.readFileSync(record, 'utf8')), picked: image }
  fs.writeFileSync(record, JSON.stringify(send, null, 2))
  return listSends(project).find((s) => s.id === id)
}

export function saveSend(project, { png, scene, mode, variants, component, note, overVariant, frame }) {
  if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,')) throw new Error('image missing')
  const date = new Date()
  const id = date.toISOString().slice(0, 19).replace(/:/g, '-')
  const folder = path.join(sendsFolder(project), id)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, 'sketch.png'), Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'))
  fs.writeFileSync(path.join(folder, 'scene.excalidraw'), String(scene ?? ''))
  const send = {
    id,
    date: date.toISOString(),
    mode: ['component', 'logo'].includes(mode) ? mode : 'sketch',
    variants: Math.min(6, Math.max(1, Number(variants) || 1)),
    component: String(component ?? ''),
    note: String(note ?? ''),
    frame: String(frame ?? ''), // name of the frame sent alone; empty = the whole drawing
    status: 'sent',
    // The sketch was drawn over a variant of an earlier send: it is a correction of that variant.
    ...(ID.test(overVariant?.send) && IMAGE.test(overVariant?.image) && { overVariant: { send: overVariant.send, image: overVariant.image } }),
  }
  fs.writeFileSync(path.join(folder, 'send.json'), JSON.stringify(send, null, 2))
  return send
}

// The current sketch lives on the Mac, in the project: it survives the browser and is found again on every device.
const currentSketchFile = (project) => path.join(project, 'design', 'sketch', 'current.excalidraw')

export function readCurrentSketch(project) {
  const file = currentSketchFile(project)
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
}

export function writeCurrentSketch(project, content) {
  const { elements, savedAt } = JSON.parse(content) // rejects what is not a sketch
  if (!Array.isArray(elements) || typeof savedAt !== 'number') throw new Error('unreadable sketch')
  const file = currentSketchFile(project)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // Writes next to it then renames: an interruption while writing does not leave a truncated file.
  fs.writeFileSync(`${file}.tmp`, content)
  fs.renameSync(`${file}.tmp`, file)
  return { savedAt }
}

const SCREENS = { 1440: 900, 768: 1024, 390: 844 }

/** Address to capture: a page of the project's site, never another origin (Barga Sketch is open on the local network). */
export function captureUrl(site, pagePath) {
  const url = new URL(String(pagePath || '/'), site)
  if (url.origin !== new URL(site).origin) throw new Error('only pages of the project\'s site can be captured')
  return url.href
}

/** Captures a whole page of the site (JPEG), at a screen's width, with the Chrome installed on the Mac. */
export async function capturePage(site, pagePath, width) {
  const address = captureUrl(site, pagePath)
  const height = SCREENS[width]
  if (!height) throw new Error('unknown width')
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    // reducedMotion: entrance animations are in their final state, not frozen midway
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    await page.goto(address, { waitUntil: 'load', timeout: 30000 })
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}) // a dev server never goes fully quiet
    // Scroll through the page to trigger what only appears on scroll, then go back to the top.
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
        scrollTo(0, y)
        await new Promise((r) => setTimeout(r, 120))
      }
      scrollTo(0, 0)
    })
    await page.waitForTimeout(1500)
    return await page.screenshot({ fullPage: true, type: 'jpeg', quality: 85 })
  } finally {
    await browser.close()
  }
}

// Mounts /api/design, /api/send(s), /api/sketch and /api/capture on the Vite server. `site` = address of the project's site locally.
export function sketchApi(project, site = 'http://localhost:3000') {
  return {
    name: 'sketch-api',
    configureServer(server) {
      server.middlewares.use('/api/design', (req, res) => {
        const file = path.join(project, 'DESIGN.md')
        const design = readDesign(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ ...design, name: design.name || path.basename(project) }))
      })
      const readBody = (req, next) => {
        const chunks = []
        let size = 0
        req.on('data', (c) => {
          size += c.length
          if (size > 80e6) req.destroy() // a sketch with images stays well below
          else chunks.push(c)
        })
        req.on('end', () => next(Buffer.concat(chunks).toString()))
      }
      const respond = (res, compute) => {
        res.setHeader('content-type', 'application/json')
        try {
          res.end(JSON.stringify(compute()))
        } catch (e) {
          res.writeHead(400).end(JSON.stringify({ error: e.message }))
        }
      }
      // /api/sends: the list · /api/sends/<id>/<file>: sketch, scene or variant · POST /api/sends/<id>/pick
      server.middlewares.use('/api/sends', (req, res) => {
        const [id, ...rest] = decodeURIComponent(req.url.split('?')[0]).split('/').filter(Boolean)
        if (!id) return respond(res, () => listSends(project))
        if (req.method === 'POST' && rest.join() === 'pick') {
          return readBody(req, (body) => respond(res, () => pickVariant(project, id, JSON.parse(body).image ?? null)))
        }
        const file = sendFile(project, id, ...rest)
        if (!file) return void res.writeHead(404).end()
        res.setHeader('content-type', TYPES[path.extname(file).toLowerCase()])
        fs.createReadStream(file).pipe(res)
      })
      // /api/sketch: the current sketch (GET to read it, PUT to save it)
      server.middlewares.use('/api/sketch', (req, res) => {
        if (req.method === 'PUT') return readBody(req, (body) => respond(res, () => writeCurrentSketch(project, body)))
        const sketch = readCurrentSketch(project)
        if (sketch === null) return void res.writeHead(404).end()
        res.setHeader('content-type', 'application/json')
        res.setHeader('cache-control', 'no-store')
        res.end(sketch)
      })
      // /api/capture?path=/services&width=1440: the image of a page of the site, to draw over it
      server.middlewares.use('/api/capture', async (req, res) => {
        const q = new URL(req.url, 'http://sketch').searchParams
        try {
          const image = await capturePage(site, q.get('path'), Number(q.get('width')) || 1440)
          res.setHeader('content-type', 'image/jpeg')
          res.end(image)
        } catch (e) {
          res.setHeader('content-type', 'application/json')
          res.writeHead(502).end(JSON.stringify({ error: /ERR_CONNECTION_REFUSED/.test(e.message) ? `the site is not responding at ${site}` : e.message.split('\n')[0] }))
        }
      })
      server.middlewares.use('/api/send', (req, res) => {
        if (req.method !== 'POST') return void res.writeHead(405).end()
        readBody(req, (body) => respond(res, () => saveSend(project, JSON.parse(body))))
      })
    },
  }
}
