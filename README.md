# broll

Zero-config Node.js CLI tool that turns declarative YAML scripts into crisp, compressed `.gif` and `.mp4` product demos for GitHub READMEs, documentation, and social posts.

![broll demo](./assets/demo.gif)

## Features

- **Zero-Config UX**: Run `npx broll-cli demo.yaml` with minimal setup—`playwright-core` and `ffmpeg-static` are bundled.
- **Auto-Start Dev Servers & Static Sites**: Use `server: "npm run dev"` to start, wait for, record, and stop your app in one command—or `serve: "./dist"` for static sites.
- **Smart `init` Detection**: `broll init` inspects `package.json` (Vite, Next.js, Astro, SvelteKit, CRA, Angular, etc.) and static folders (`dist/`, `build/`, `index.html`) to pre-configure your `demo.yaml`.
- **100% Local Execution**: No external API keys or cloud services required.
- **Studio Polish by Default**:
  - Hides browser chrome and injects a smooth gliding SVG pointer with expanding click ripples.
  - Automatically trims blank startup frames before initial page load finishes (`trim_start: true`).
  - Two-pass `palettegen` + `paletteuse` FFmpeg pipeline keeps UI text crisp and file sizes under GitHub's 10 MB limit.
  - Supports `.gif` and H.264 `.mp4` (`yuv420p`, `-crf 20`, `+faststart`) exports.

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

1. Generate a project-aware `demo.yaml` inside your project folder:

```bash
npx broll-cli init
```

2. Review or customize the steps in `demo.yaml`, then record in a single command:

```bash
npx broll-cli demo.yaml
```

## CLI Usage

```text
broll <config.yaml> [options]
broll init [-f <filename>]
```

### Options

| Flag | Description |
| --- | --- |
| `-o, --out <path>` | Override output file path (`.gif` or `.mp4`) |
| `-u, --url <url>` | Override target URL (or local HTML file path) |
| `--serve <dir>` | Serve a static directory locally during recording |
| `--server <cmd>` | Start and stop a dev server command during recording |
| `--fps <number>` | Override frame rate |
| `--width <number>` | Override output width (maintains aspect ratio) |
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

# Recording settings (optional; defaults shown below)
viewport:
  width: 1280
  height: 720
fps: 15                     # Recommended: 12-15 for GIF, 30 for MP4
cursor: true                # Inject visible gliding cursor + click ripples
trim_start: true            # Automatically cut initial blank frames before page load finishes
background: null            # Optional hex color padding (e.g., "#111827") for studio framing

# Sequential actions executed after initial page load
steps:
  - wait: 600               # Pause in milliseconds
  - hover: "nav a.docs"     # Smoothly move cursor to selector
  - wait: 300
  - click: "input[name='search']"
  - type:
      selector: "input[name='search']"
      text: "authentication"
      delay: 55             # Keystroke delay in ms for realistic typing
  - press: "Enter"
  - wait: 1000
  - scroll:
      y: 450                # Smooth vertical scroll in pixels
      duration: 500
  - click: "button:has-text('Copy Snippet')"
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
| `press` | `string` (key name, e.g., `"Enter"`) | Presses a keyboard key via `page.keyboard.press()`. |
| `scroll` | `{ x?, y?, selector?, duration? }` | Smoothly scrolls window or target container (`behavior: "smooth"`). |

## Running the Included Demo

`examples/demo.yaml` uses the built-in static server (`serve: "."`), so you can run it directly in one command:

```bash
npx broll-cli examples/demo.yaml
```

## License

MIT
