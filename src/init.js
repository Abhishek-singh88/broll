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
  - hover: "p"              # Smoothly move cursor to selector
  - wait: 800
`;

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function detectPackageManager(targetDir) {
  if (await fileExists(path.join(targetDir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (await fileExists(path.join(targetDir, 'yarn.lock'))) return 'yarn';
  if (
    (await fileExists(path.join(targetDir, 'bun.lockb'))) ||
    (await fileExists(path.join(targetDir, 'bun.lock')))
  ) {
    return 'bun';
  }
  return 'npm';
}

function formatRunCommand(pm, scriptName) {
  if (pm === 'yarn') return `yarn ${scriptName}`;
  if (pm === 'pnpm') return `pnpm ${scriptName}`;
  if (pm === 'bun') return scriptName === 'start' ? 'bun start' : `bun run ${scriptName}`;
  return scriptName === 'start' ? 'npm start' : `npm run ${scriptName}`;
}

function extractPortFromScript(scriptText) {
  if (!scriptText) return null;
  const match = scriptText.match(/(?:--port|-p)\s+(\d{2,5})\b/);
  return match ? Number(match[1]) : null;
}

export async function detectProjectSetup(targetDir = process.cwd()) {
  const pkgPath = path.join(targetDir, 'package.json');

  if (await fileExists(pkgPath)) {
    try {
      const raw = await fs.readFile(pkgPath, 'utf8');
      const pkg = JSON.parse(raw);
      const scripts = pkg.scripts || {};
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      const pm = await detectPackageManager(targetDir);

      const scriptName = scripts.dev ? 'dev' : scripts.start ? 'start' : scripts.preview ? 'preview' : null;
      if (scriptName) {
        const scriptBody = scripts[scriptName];
        const explicitPort = extractPortFromScript(scriptBody);
        let port = explicitPort;
        let framework = 'Node.js';

        if (deps.vite || deps['@sveltejs/kit'] || /\bvite\b/.test(scriptBody)) {
          framework = deps['@sveltejs/kit'] ? 'SvelteKit' : 'Vite';
          port = port ?? (scriptName === 'preview' ? 4173 : 5173);
        } else if (deps.next || /\bnext\b/.test(scriptBody)) {
          framework = 'Next.js';
          port = port ?? 3000;
        } else if (deps.astro || /\bastro\b/.test(scriptBody)) {
          framework = 'Astro';
          port = port ?? 4321;
        } else if (deps.nuxt || /\bnuxt\b/.test(scriptBody)) {
          framework = 'Nuxt';
          port = port ?? 3000;
        } else if (deps['@angular/cli'] || /\bng serve\b/.test(scriptBody)) {
          framework = 'Angular';
          port = port ?? 4200;
        } else if (deps['react-scripts']) {
          framework = 'Create React App';
          port = port ?? 3000;
        } else if (deps.parcel) {
          framework = 'Parcel';
          port = port ?? 1234;
        } else {
          port = port ?? 3000;
        }

        const command = formatRunCommand(pm, scriptName);
        const url = `http://localhost:${port}`;
        return {
          kind: 'server',
          framework,
          server: command,
          url,
          summary: `${framework} (${command} -> ${url})`,
        };
      }
    } catch {
      // Ignore malformed package.json and continue fallback detection
    }
  }

  const staticCandidates = [
    { dir: './dist', check: 'dist/index.html' },
    { dir: './build', check: 'build/index.html' },
    { dir: './public', check: 'public/index.html' },
    { dir: '.', check: 'index.html' },
  ];

  for (const candidate of staticCandidates) {
    if (await fileExists(path.join(targetDir, candidate.check))) {
      return {
        kind: 'static',
        serve: candidate.dir,
        url: '/',
        summary: `static site (${candidate.dir})`,
      };
    }
  }

  return {
    kind: 'default',
    url: 'https://example.com',
    summary: null,
  };
}

function buildTemplateFromSetup(setup) {
  if (setup.kind === 'server') {
    return `# Auto-detected ${setup.framework} project
# broll-cli will start this server automatically, record the demo, and stop it cleanly.
server: "${setup.server}"
url: "${setup.url}"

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
  - hover: "body"           # Smoothly move cursor to selector (update with your app selectors)
  - wait: 800
`;
  }

  if (setup.kind === 'static') {
    return `# Auto-detected static site (${setup.serve})
# broll-cli will serve this directory locally on an ephemeral port during recording.
serve: "${setup.serve}"
url: "${setup.url}"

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
  - hover: "body"           # Smoothly move cursor to selector (update with your page selectors)
  - wait: 800
`;
  }

  return STARTER_TEMPLATE;
}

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

  const setup = await detectProjectSetup(targetDir);
  const content = buildTemplateFromSetup(setup);
  await fs.writeFile(targetPath, content, 'utf8');
  return targetPath;
}
