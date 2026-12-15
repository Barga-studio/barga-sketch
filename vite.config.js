import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { sketchApi } from './api.js'

// PROJECT = folder of the site being worked on (its DESIGN.md design system, its sketches).
const project = path.resolve(process.env.PROJECT || process.cwd())

export default defineConfig({
  // SITE = address of the project's site locally (to capture its pages).
  plugins: [react(), sketchApi(project, process.env.SITE)],
  // host: true = reachable from the iPad on the local network (no authentication).
  server: { host: true, port: Number(process.env.PORT) || 3080, strictPort: true },
})
