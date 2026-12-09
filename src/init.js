import fs from 'node:fs/promises';
import path from 'node:path';

export const STARTER_TEMPLATE = `# Target URL to record (supports localhost or live URLs)
url: "https://example.com"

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
  - hover: "h1"             # Smoothly move cursor to selector
  - wait: 400
  - click: "a"              # Smoothly move cursor, trigger ripple, and click
  - wait: 1000
`;

export async function initDemoConfig(targetDir = process.cwd(), filename = 'demo.yaml') {
  const targetPath = path.resolve(targetDir, filename);

  try {
    await fs.access(targetPath);
    throw new Error(`${filename} already exists at ${targetPath}. Remove or rename it first.`);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw err;
    }
  }

  await fs.writeFile(targetPath, STARTER_TEMPLATE, 'utf8');
  return targetPath;
}
