# broll

Zero-config Node.js CLI tool that turns declarative YAML scripts (or interactive browser sessions) into studio-grade `.gif` and `.mp4` product demos for GitHub READMEs, documentation, and social posts.

![broll demo](./assets/demo.gif)

## Features

- **Zero-Config UX**: Run `npx broll-cli demo.yaml` with minimal setup—`playwright-core` and `ffmpeg-static` are bundled.
- **Interactive Recorder (`broll record`)**: Click and type in Chrome normally once, close the window, and `broll` auto-generates `demo.yaml` with smart selectors.
- **Studio Window Frame & Gradient Backdrops**: Wrap captures in a rounded macOS-style window frame with soft shadows over curated gradients (`aurora`, `midnight`, `sunset`, `emerald`, `slate`, `light`).
- **Smooth Auto-Zoom, Keystroke HUD & Captions**: Automatically zoom into clicks/typing (`zoom: true`), display keycap badges (`showKeys: true`), and render step captions (`caption: "..."`).
- **Auto-Start Dev Servers & Static Sites**: Use `server: "npm run dev"` to start, wait for, record, and stop your app in one command—or `serve: "./dist"` for static sites.
- **Smart `init` Detection**: `broll init` inspects `package.json` (Vite, Next.js, Astro, SvelteKit, CRA, Angular, etc.) and static folders (`dist/`, `build/`, `index.html`) to pre-configure your `demo.yaml`.
- **Two-Pass GIF & H.264 MP4 Pipeline**: `palettegen` + `paletteuse` keeps UI text sharp and file sizes under GitHub's 10 MB limit.

## Installation

```bash
npm install -g broll-cli
# or use directly with npx
npx broll-cli init
```

If Google Chrome or Microsoft Edge is already installed on your system, `broll` detects and uses it automatically with zero extra browser downloads (you only need Playwright's ~2 MB video helper once):

```bash
npx playwright-core install ffmpeg
```

If neither Chrome nor Edge is installed, install Playwright's Chromium + ffmpeg once:

```bash
npx playwright-core install chromium ffmpeg
```

## Quick Start

### Option A: Interactive Recording (No Manual Selectors)
```bash
npx broll-cli record          # Auto-detects local project or pass a URL/folder
# Click & type in Chrome, then close the browser window to save demo.yaml
npx broll-cli demo.yaml
```

### Option B: Declarative `init`
```bash
npx broll-cli init
npx broll-cli demo.yaml
```

## CLI Usage

```text
broll <config.yaml> [options]
broll record [target] [options]
broll init [-f <filename>]
```

### Render Options (`broll <config.yaml>`)

| Flag | Description |
| --- | --- |
| `-o, --out <path>` | Override output file path (`.gif` or `.mp4`) |
| `-u, --url <url>` | Override target URL (or local HTML file path) |
| `--serve <dir>` | Serve a static directory locally during recording |
| `--server <cmd>` | Start and stop a dev server command during recording |
| `--fps <number>` | Override frame rate |
| `--width <number>` | Override output width (maintains aspect ratio) |
| `--frame <theme>` | Studio window frame theme (`aurora`, `midnight`, `sunset`, `emerald`, `slate`, `light`, `none`) |
| `--zoom [factor]` | Auto-zoom on clicks/typing (`true` or factor like `1.4`) |
| `--headed` | Launch visible Chromium window for debugging selectors |
| `--no-cursor` | Disable visual cursor injection |

## YAML Configuration Schema

```yaml
# Optional: automatically start your dev server, wait for `url`, and stop it when done
server: "npm run dev"
# Or serve a static build folder directly (cannot be combined with `server`):
# serve: "./dist"

# Target URL to record (supports localhost, live URLs, relative path with `serve`, or local ./index.html)
url: "http://localhost:3000"

# Output file path (.gif or .mp4). Overrides --out CLI flag if omitted.
output: "./assets/demo.gif"

# Studio framing & polish (optional)
viewport:
  width: 1280
  height: 720
fps: 15                     # Recommended: 12-15 for GIF, 30 for MP4
cursor: true                # Inject visible gliding cursor + click ripples
trim_start: true            # Automatically cut initial blank frames before page load finishes
frame:                      # true, theme name ("aurora"), or frame object
  theme: "aurora"
  urlBar: true
zoom: 1.3                   # Auto-zoom into clicks/typing (or false)
showKeys: true              # Show keycap HUD when `press` runs

# Sequential actions executed after initial page load
steps:
  - wait: 600
    caption: "Navigate and search"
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
| `wait` | `number` (ms) | Pauses execution for the given milliseconds. |
| `goto` | `string` (URL) | Navigates to a new URL mid-recording (`waitUntil: "networkidle"`). |
| `hover` | `string` (CSS/Playwright selector) | Calculates element center `(x, y)` and moves mouse smoothly over 18 steps. |
| `click` | `string` or `{ selector, button }` | Smoothly moves cursor to element center, triggers visual ripple, and clicks. |
| `type` | `{ selector?, text, delay? }` or `string` | Focuses selector (if provided) and types characters with realistic human delay (default `50`ms). |
| `press` | `string` (key name, e.g., `"Enter"`) | Presses a keyboard key via `page.keyboard.press()` (shows keycap HUD if `showKeys: true`). |
| `scroll` | `{ x?, y?, selector?, duration? }` | Smoothly scrolls window or target container (`behavior: "smooth"`). |

Every step also supports optional `caption: "..."` (bottom pill toast) and `zoom: <factor|false>`.

## Running the Included Demo

`examples/demo.yaml` uses the built-in static server (`serve: "."`), studio frame, auto-zoom, and captions—run it directly in one command:

```bash
npx broll-cli examples/demo.yaml
```

## License

MIT
