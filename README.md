# Barga Sketch

Sketch website components on an iPad with Apple Pencil. Your AI agent (Claude
Code, Codex…) reads each sketch and answers with design variants, or builds the
real component, and the result comes back on the iPad.

![You sketch on the iPad; the agent on your computer reads the sketch and sends variants back to the iPad](docs/hero.jpg)

## How it works

**1. Sketch and send.** Draw the component in a frame, add labels for what the
drawing does not say, and send one frame or the whole drawing.

![The send dialog: choose the area, sketch or real component, number of versions](docs/send.jpg)

**2. The agent answers.** Its variants appear in the history, next to your
sketch.

![The history: your sketch and three variants from the agent](docs/history.jpg)

**3. Correct on top.** Draw over a variant, label what to change, and send it
back.

![Drawing over a variant: the title circled, with a label asking to move it](docs/draw-over.jpg)

## Features

- **Draw**: tool wheel, live-smoothed pencil (0–100), three layers, frames at
  real screen size (desktop, tablet, mobile), placeholders for images and text.
- **Soft pencil**: graphite that reacts to the Apple Pencil. Press harder for a
  darker line, lay the pencil on its side for a wide, light one.
- **Logos**: a square logo artboard and a logo mode: the agent answers a rough
  mark with clean SVG proposals, shown large, small and reversed.
- **Brief**: yellow labels with an arrow, addressed to the agent.
- **Start from what exists**: capture a page of the site, or import an image, and
  draw over it.
- **Send** one frame or the whole drawing, as a sketch (N variants), a real component
  or a logo.
- **History**: every send, its status, the agent's variants; pick one, or draw
  over it and send a correction.
- **Per project**: colours come from the project's `DESIGN.md`; sketches are
  stored in the project under `design/sketch/` (`sends/<id>/` for each send,
  `current.excalidraw` for the sketch in progress).

## Requirements

Node 20+, Google Chrome (page captures), and an iPad on the same Wi-Fi as the
computer.

## Install

**Claude Code**

```
/plugin marketplace add Barga-studio/barga-sketch
/plugin install barga-sketch@barga-sketch
```

**Codex**

```
codex plugin marketplace add Barga-studio/barga-sketch
codex plugin add barga-sketch@barga-sketch
```

**Any other agent**: clone the repository and point the agent at
`skills/barga-sketch/SKILL.md`.

Then install the dependencies once, in the plugin's folder: `npm install`.

## Use

In the website project, ask the agent: "start Barga Sketch". It runs the tool,
gives you the address to open on the iPad, and waits for your sketches.

By hand:

```bash
node bin/barga-sketch.js start --project ../my-site --site http://localhost:3000
node bin/barga-sketch.js wait --project ../my-site
node bin/barga-sketch.js variants <send-id> 1.jpg 2.jpg 3.jpg --project ../my-site
node bin/barga-sketch.js shot variant.html variant.jpg --width 1440 --height 900
```

## Security

The tool listens on the local network **without a password**: anyone on the same
network can open it, read the sketches and send one. Use it on a network you
trust and stop it when you are done. Page capture only reaches the project's own
site (`--site`).

## Development

```bash
npm install
npm test
PROJECT=../my-site SITE=http://localhost:3000 npm run dev
```

Vite + React + Excalidraw (drawing engine, its interface hidden). The server API
is a Vite plugin in `api.js`.
