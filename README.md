# broll

[![npm version](https://img.shields.io/npm/v/broll-cli.svg?style=flat-square)](https://www.npmjs.com/package/broll-cli)
[![license](https://img.shields.io/npm/l/broll-cli.svg?style=flat-square)](https://github.com/Abhishek-singh88/broll/blob/main/LICENSE)
[![node](https://img.shields.io/node/v/broll-cli.svg?style=flat-square)](https://nodejs.org)

Zero-config Node.js CLI tool that turns declarative YAML scripts or interactive browser sessions into compressed, studio-framed `.gif` and `.mp4` product demos for documentation, READMEs, and release notes.

![broll demo](https://raw.githubusercontent.com/Abhishek-singh88/broll/main/assets/demo.gif)

## Highlights

- **Interactive Recording (`broll record`)**: Click, type, and scroll through your app in Chrome once; `broll` generates a structured `demo.yaml` with resilient selectors when you close the browser.
- **Studio Window Framing**: Wraps captures in a rounded macOS-style window frame with soft shadows, optional address bar, and curated gradient backdrops (`aurora`, `midnight`, `sunset`, `emerald`, `slate`, `light`).
- **Gliding Cursor, Auto-Zoom, Captions & Keystroke HUD**: Injects a smooth interpolated pointer with click ripples, smoothly zooms into clicks and typing, renders step captions, and displays keycap badges for `press` actions.
- **Zero-Friction Server Lifecycle**: Automatically start and stop dev servers (`server: "npm run dev"`) or serve static directories (`serve: "./dist"`) during recording.
- **Framework-Aware Scaffolding**: `broll init` inspects `package.json` (Next.js, Vite, Astro, SvelteKit, CRA, Angular) and static folders (`dist/`, `build/`, `public/`, `index.html`) to pre-configure ports and commands.
- **High-Sharpness Compression**: Uses a two-pass `palettegen` / `paletteuse` FFmpeg pipeline for sharp UI text under GitHub's 10 MB GIF limit, alongside H.264 `.mp4` (`yuv420p`, `-crf 20`, `+faststart`) export.
- **100% Local Execution**: Runs locally with no external APIs or cloud dependencies.

## Installation

```bash
npm install -g broll-cli
```

Or run directly without a global install:

```bash
npx broll-cli --help
```

### Browser Setup

`broll-cli` uses `playwright-core` and automatically detects an existing **Google Chrome** or **Microsoft Edge** installation on your machine. You only need Playwright's ~2 MB video helper once:

```bash
npx playwright-core install ffmpeg
```

If neither Chrome nor Edge is installed, install Playwright's Chromium binary alongside `ffmpeg`:

```bash
npx playwright-core install chromium ffmpeg
```

## Quick Start

### Option 1: Interactive Recording

```bash
# Inside any web project directory (auto-detects dev server or static build)
broll record

# Interact with your app in Chrome, then close the browser window to write demo.yaml
broll demo.yaml
```

### Option 2: Declarative Configuration

```bash
broll init
# Edit demo.yaml as needed, then render:
broll demo.yaml
```

## CLI Reference

```text
broll <config.yaml> [options]
broll record [target] [options]
broll init [-f <filename>]
```

### `broll <config.yaml>` Options

| Flag | Description |
| --- | --- |
| `-o, --out <path>` | Override output file path (`.gif` or `.mp4`) |
| `-u, --url <url>` | Override target URL or local HTML file path |
| `--serve <dir>` | Serve a static directory locally during recording |
| `--server <cmd>` | Start and stop a dev server command during recording |
| `--fps <number>` | Override output frame rate |
| `--width <number>` | Override output width while maintaining aspect ratio |
| `--frame <theme>` | Studio frame theme (`aurora`, `midnight`, `sunset`, `emerald`, `slate`, `light`, `none`) |
| `--zoom [factor]` | Enable auto-zoom on clicks/typing (`true` or factor such as `1.4`) |
| `--headed` | Launch visible browser window for debugging selectors |
| `--no-cursor` | Disable visual cursor injection |

### `broll record [target]` Options

| Flag | Description |
| --- | --- |
| `-o, --out <yamlPath>` | Output YAML config path (default: `demo.yaml`) |
| `--output <mediaPath>` | Target media path written into the generated YAML (default: `./assets/demo.gif`) |
| `--serve <dir>` | Serve a static directory while recording |
| `--server <cmd>` | Start and stop a dev server command while recording |
| `--frame <theme>` | Default studio frame theme in the generated YAML (default: `aurora`) |
| `--no-zoom` | Disable `zoom: true` in the generated YAML |

## YAML Configuration Schema

```yaml
# Optional: start a dev server, wait until `url` responds, and stop it after recording
server: "npm run dev"
# Or serve a static build folder directly (mutually exclusive with `server`):
# serve: "./dist"

# Target URL (supports localhost, live URLs, relative path with `serve`, or local ./index.html)
url: "http://localhost:3000"

# Output file path (.gif or .mp4)
output: "./assets/demo.gif"

# Recording & studio settings (optional)
viewport:
  width: 1280
  height: 720
fps: 15                     # Recommended: 12-15 for GIF, 30 for MP4
cursor: true                # Inject gliding pointer + click ripples
trim_start: true            # Trim blank startup frames before initial page load settles
frame:                      # true, theme name ("aurora"), or frame options object
  theme: "aurora"
  urlBar: true
  padding: 48
  radius: 12
  titlebar: true
  shadow: true
zoom: 1.3                   # Auto-zoom factor on click/type steps (or false)
showKeys: true              # Display keycap HUD during `press` steps

# Sequential actions executed after initial page load
steps:
  - wait: 600
    caption: "Navigate and focus search"
  - hover: "nav a.docs"
  - wait: 300
  - click: "input[name='search']"
  - type:
      selector: "input[name='search']"
      text: "authentication"
      delay: 55
  - press: "Enter"
  - wait: 1000
  - scroll:
      y: 450
      duration: 500
  - click: "button:has-text('Copy Snippet')"
    zoom: 1.4
  - wait: 1200
```

### Supported Step Actions

| Action | Input Format | Behavior |
| --- | --- | --- |
| `wait` | `number` (ms) | Pauses execution for the specified duration. |
| `goto` | `string` (URL) | Navigates to a URL mid-recording (`waitUntil: "networkidle"`). |
| `hover` | `string` (selector) | Moves cursor smoothly to element center over 18 interpolated steps. |
| `click` | `string` or `{ selector, button }` | Moves cursor smoothly to element center, triggers click ripple, and clicks. |
| `type` | `{ selector?, text, delay? }` or `string` | Focuses selector (if provided) and types with realistic per-keystroke delay (default: `50`ms). |
| `press` | `string` (key name, e.g. `"Enter"`) | Presses a keyboard key via `page.keyboard.press()` and displays keycap HUD when `showKeys: true`. |
| `scroll` | `{ x?, y?, selector?, duration? }` | Smoothly scrolls the window or target container (`behavior: "smooth"`). |

Every step also accepts optional `caption: "..."` (overlay pill) and `zoom: <factor|false>` (per-step zoom override).

## Framework Examples

`broll` works with any web stack via `server:` or `serve:`:

```yaml
# FastAPI / Uvicorn
server: "uvicorn main:app --port 8000"
url: "http://localhost:8000"
```

```yaml
# Django
server: "python manage.py runserver 8000"
url: "http://localhost:8000"
```

```yaml
# Static build output
serve: "./dist"
url: "/"
```

## Running the Included Demo

Run the included showcase configuration in a single command:

```bash
npx broll-cli examples/demo.yaml
```

## License

[MIT](./LICENSE)
