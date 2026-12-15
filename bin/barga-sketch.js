#!/usr/bin/env node
// Barga Sketch CLI — what an AI agent (Claude Code, Codex…) runs to work with the iPad sketch tool.
//   start     serve the sketch tool for a project (blocks; run it in the background)
//   wait      block until the next sketch is sent from the iPad, then print it as JSON
//   variants  hand variant images back to the iPad history
//   shot      screenshot a page or an HTML file (to turn a variant into an image)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HELP = `Barga Sketch

  barga-sketch start    [--project <dir>] [--site <url>] [--port 3080]
  barga-sketch wait     [--project <dir>] [--timeout <minutes>]
  barga-sketch variants <send-id> <image>... [--project <dir>]
  barga-sketch shot     <url-or-html-file> <out.jpg|png> [--width 1440] [--height 900] [--full]

--project defaults to the current directory (the website being designed).
--site is the address of that website's local dev server, used to capture its pages.`

const { values: o, positionals: [command, ...rest] } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: 'string' }, site: { type: 'string' }, port: { type: 'string' }, timeout: { type: 'string' },
    width: { type: 'string' }, height: { type: 'string' }, full: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  },
})
const project = path.resolve(o.project || process.cwd())
const fail = (message) => (console.error(message), process.exit(1))

if (!fs.existsSync(path.join(root, 'node_modules'))) fail(`Dependencies are missing. Run once:\n  npm install --prefix "${root}"`)

if (command === 'start') {
  Object.assign(process.env, { PROJECT: project, ...(o.site && { SITE: o.site }), ...(o.port && { PORT: o.port }) })
  const { createServer } = await import('vite')
  const server = await createServer({ root, configFile: path.join(root, 'vite.config.js'), logLevel: 'warn' })
  await server.listen()
  const { local = [], network = [] } = server.resolvedUrls ?? {}
  console.log(`Barga Sketch is running for ${project}`)
  console.log(`  iPad (same Wi-Fi): ${network[0] ?? 'no network address found'}`)
  console.log(`  this computer:     ${local[0]}`)
  console.log('No password: anyone on this network can open it. Stop it on a network you do not trust.')
} else if (command === 'wait') {
  const { pendingSend } = await import('../api.js')
  const deadline = o.timeout ? Date.now() + Number(o.timeout) * 60000 : Infinity
  for (;;) {
    const send = pendingSend(project, true)
    if (send) {
      await new Promise((r) => setTimeout(r, 500)) // the files of the send are written just before its record
      console.log(JSON.stringify({ ...send, sketch: path.join(send.folder, 'sketch.png'), scene: path.join(send.folder, 'scene.excalidraw') }, null, 2))
      break
    }
    if (Date.now() > deadline) (console.log('No sketch was sent before the timeout.'), process.exit(2))
    await new Promise((r) => setTimeout(r, 3000))
  }
} else if (command === 'variants') {
  const { putVariants } = await import('../api.js')
  const [id, ...images] = rest
  if (!id) fail(HELP)
  try {
    console.log(`Variants ready in the iPad history: ${putVariants(project, id, images.map((i) => path.resolve(i))).join(', ')}`)
  } catch (e) {
    fail(e.message)
  }
} else if (command === 'shot') {
  const [source, output] = rest
  if (!source || !/\.(png|jpe?g)$/i.test(output ?? '')) fail(HELP)
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => fail('Google Chrome is required for screenshots and was not found.'))
  try {
    const page = await browser.newPage({ viewport: { width: Number(o.width) || 1440, height: Number(o.height) || 900 }, reducedMotion: 'reduce' })
    await page.goto(/^(https?|file):/.test(source) ? source : pathToFileURL(path.resolve(source)).href, { waitUntil: 'load', timeout: 30000 })
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.resolve(output), fullPage: !!o.full, ...(/jpe?g$/i.test(output) && { type: 'jpeg', quality: 85 }) })
    console.log(path.resolve(output))
  } finally {
    await browser.close()
  }
} else {
  console.log(HELP)
  process.exit(command && !o.help ? 1 : 0)
}
