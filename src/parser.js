import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

export const DEFAULTS = {
  output: './demo.gif',
  viewport: {
    width: 1280,
    height: 720,
  },
  fps: 15,
  cursor: true,
  trim_start: true,
  background: null,
  frame: false,
  zoom: false,
  showKeys: true,
  timeout: 5000,
};

const SUPPORTED_ACTIONS = new Set([
  'wait',
  'goto',
  'hover',
  'click',
  'type',
  'press',
  'scroll',
]);

function validateStep(step, index) {
  if (!step || typeof step !== 'object' || Array.isArray(step)) {
    throw new Error(`Invalid step at index ${index}: expected an action object.`);
  }

  const keys = Object.keys(step).filter((key) => SUPPORTED_ACTIONS.has(key));
  if (keys.length === 0) {
    const provided = Object.keys(step).join(', ') || 'empty object';
    throw new Error(
      `Unsupported or missing action at step ${index + 1} (${provided}). Supported actions: ${[...SUPPORTED_ACTIONS].join(', ')}.`
    );
  }
  if (keys.length > 1) {
    throw new Error(
      `Step ${index + 1} contains multiple actions (${keys.join(', ')}). Put each action in its own step item.`
    );
  }

  const action = keys[0];
  const value = step[action];

  switch (action) {
    case 'wait':
      if (typeof value !== 'number' || Number.isNaN(value) || value < 0) {
        throw new Error(`Step ${index + 1} (wait): expected a non-negative number in milliseconds.`);
      }
      break;
    case 'goto':
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`Step ${index + 1} (goto): expected a non-empty URL string.`);
      }
      break;
    case 'hover':
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`Step ${index + 1} (hover): expected a non-empty selector string.`);
      }
      break;
    case 'click':
      if (typeof value === 'string') {
        if (!value.trim()) {
          throw new Error(`Step ${index + 1} (click): selector cannot be empty.`);
        }
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (typeof value.selector !== 'string' || !value.selector.trim()) {
          throw new Error(`Step ${index + 1} (click): expected a non-empty "selector" string.`);
        }
        if (
          value.button !== undefined &&
          !['left', 'right', 'middle'].includes(value.button)
        ) {
          throw new Error(
            `Step ${index + 1} (click): "button" must be "left", "right", or "middle".`
          );
        }
      } else {
        throw new Error(
          `Step ${index + 1} (click): expected a selector string or { selector, button }.`
        );
      }
      break;
    case 'type':
      if (typeof value === 'string') {
        if (value.length === 0) {
          throw new Error(`Step ${index + 1} (type): text cannot be empty.`);
        }
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (typeof value.text !== 'string') {
          throw new Error(`Step ${index + 1} (type): expected a "text" string.`);
        }
        if (value.selector !== undefined && (typeof value.selector !== 'string' || !value.selector.trim())) {
          throw new Error(`Step ${index + 1} (type): "selector" must be a non-empty string if provided.`);
        }
        if (value.delay !== undefined && (typeof value.delay !== 'number' || value.delay < 0)) {
          throw new Error(`Step ${index + 1} (type): "delay" must be a non-negative number.`);
        }
      } else {
        throw new Error(
          `Step ${index + 1} (type): expected a string or { selector?, text, delay? }.`
        );
      }
      break;
    case 'press':
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`Step ${index + 1} (press): expected a non-empty key name (e.g. "Enter").`);
      }
      break;
    case 'scroll':
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(
          `Step ${index + 1} (scroll): expected an object like { x?, y?, selector?, duration? }.`
        );
      }
      if (value.x !== undefined && typeof value.x !== 'number') {
        throw new Error(`Step ${index + 1} (scroll): "x" must be a number.`);
      }
      if (value.y !== undefined && typeof value.y !== 'number') {
        throw new Error(`Step ${index + 1} (scroll): "y" must be a number.`);
      }
      if (value.duration !== undefined && (typeof value.duration !== 'number' || value.duration < 0)) {
        throw new Error(`Step ${index + 1} (scroll): "duration" must be a non-negative number.`);
      }
      break;
    default:
      break;
  }

  let caption;
  if (step.caption !== undefined) {
    if (step.caption !== null && step.caption !== false && typeof step.caption !== 'string') {
      throw new Error(`Step ${index + 1} (caption): expected a string, false, or null.`);
    }
    caption = step.caption;
  }

  let zoom;
  if (step.zoom !== undefined) {
    zoom = normalizeZoomValue(step.zoom, `Step ${index + 1} (zoom)`);
  }

  return { action, value, caption, zoom };
}

function normalizeZoomValue(rawZoom, label) {
  if (rawZoom === undefined || rawZoom === false || rawZoom === null) {
    return false;
  }
  if (rawZoom === true) {
    return 1.35;
  }
  const num = Number(rawZoom);
  if (!Number.isFinite(num) || num <= 1 || num > 4) {
    throw new Error(`Invalid ${label}: expected true, false, or a zoom factor between 1.05 and 4.`);
  }
  return num;
}

function normalizeFrameConfig(rawFrame, configPath) {
  if (rawFrame === undefined || rawFrame === false || rawFrame === null || rawFrame === 'none') {
    return null;
  }
  if (rawFrame === true) {
    return {
      theme: 'aurora',
      background: null,
      padding: 48,
      radius: 12,
      titlebar: true,
      urlBar: false,
      shadow: true,
    };
  }
  if (typeof rawFrame === 'string') {
    if (!rawFrame.trim()) {
      throw new Error(`Invalid "frame" in ${configPath}: theme name cannot be empty.`);
    }
    return {
      theme: rawFrame.trim(),
      background: null,
      padding: 48,
      radius: 12,
      titlebar: true,
      urlBar: false,
      shadow: true,
    };
  }
  if (typeof rawFrame === 'object' && !Array.isArray(rawFrame)) {
    const padding = rawFrame.padding ?? 48;
    const radius = rawFrame.radius ?? 12;
    if (!Number.isInteger(padding) || padding < 0 || padding > 240) {
      throw new Error(`Invalid "frame.padding" in ${configPath}: expected an integer between 0 and 240.`);
    }
    if (!Number.isInteger(radius) || radius < 0 || radius > 48) {
      throw new Error(`Invalid "frame.radius" in ${configPath}: expected an integer between 0 and 48.`);
    }
    return {
      theme: rawFrame.theme || 'aurora',
      background: rawFrame.background ?? null,
      padding,
      radius,
      titlebar: rawFrame.titlebar ?? true,
      urlBar: rawFrame.urlBar ?? false,
      shadow: rawFrame.shadow ?? true,
    };
  }
  throw new Error(`Invalid "frame" in ${configPath}: expected boolean, theme name, or frame object.`);
}

function normalizeServerConfig(rawServer, baseDir, configPath) {
  if (!rawServer) return null;

  if (typeof rawServer === 'string') {
    if (!rawServer.trim()) {
      throw new Error(`Invalid "server" in ${configPath}: command cannot be empty.`);
    }
    return {
      command: rawServer.trim(),
      cwd: baseDir,
      readyTimeout: 30000,
      readyUrl: null,
    };
  }

  if (typeof rawServer === 'object' && !Array.isArray(rawServer)) {
    if (typeof rawServer.command !== 'string' || !rawServer.command.trim()) {
      throw new Error(`Invalid "server" in ${configPath}: expected a non-empty "command" string.`);
    }
    const readyTimeout = rawServer.readyTimeout ?? 30000;
    if (typeof readyTimeout !== 'number' || readyTimeout <= 0) {
      throw new Error(`Invalid "server.readyTimeout" in ${configPath}: expected a positive number.`);
    }
    if (rawServer.readyUrl !== undefined && rawServer.readyUrl !== null) {
      try {
        new URL(rawServer.readyUrl);
      } catch {
        throw new Error(`Invalid "server.readyUrl" in ${configPath}: "${rawServer.readyUrl}" is not a valid URL.`);
      }
    }
    return {
      command: rawServer.command.trim(),
      cwd: rawServer.cwd ? path.resolve(baseDir, rawServer.cwd) : baseDir,
      readyTimeout,
      readyUrl: rawServer.readyUrl ?? null,
    };
  }

  throw new Error(`Invalid "server" in ${configPath}: expected a command string or { command, cwd?, readyTimeout? }.`);
}

function normalizeServeConfig(rawServe, baseDir, configPath) {
  if (!rawServe) return null;

  if (typeof rawServe === 'string') {
    if (!rawServe.trim()) {
      throw new Error(`Invalid "serve" in ${configPath}: directory cannot be empty.`);
    }
    return {
      dir: path.resolve(baseDir, rawServe.trim()),
      port: 0,
      spa: true,
    };
  }

  if (typeof rawServe === 'object' && !Array.isArray(rawServe)) {
    if (typeof rawServe.dir !== 'string' || !rawServe.dir.trim()) {
      throw new Error(`Invalid "serve" in ${configPath}: expected a non-empty "dir" string.`);
    }
    const port = rawServe.port ?? 0;
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`Invalid "serve.port" in ${configPath}: expected an integer between 0 and 65535.`);
    }
    return {
      dir: path.resolve(baseDir, rawServe.dir.trim()),
      port,
      spa: rawServe.spa ?? true,
    };
  }

  throw new Error(`Invalid "serve" in ${configPath}: expected a directory string or { dir, port?, spa? }.`);
}

function isLocalFileReference(value) {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) {
    return false;
  }
  return (
    value.startsWith('./') ||
    value.startsWith('../') ||
    value.startsWith('/') ||
    /\.html?$/i.test(value)
  );
}

export async function parseConfig(configPath, overrides = {}) {
  const resolvedConfigPath = path.resolve(configPath);
  const configDir = path.dirname(resolvedConfigPath);

  let rawContent;
  try {
    rawContent = await fs.readFile(resolvedConfigPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`Config file not found: ${resolvedConfigPath}`);
    }
    throw new Error(`Failed to read config file ${resolvedConfigPath}: ${err.message}`);
  }

  let parsed;
  try {
    parsed = YAML.parse(rawContent);
  } catch (err) {
    throw new Error(`Invalid YAML in ${configPath}: ${err.message}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid config in ${configPath}: expected a YAML mapping object.`);
  }

  const hasExplicitHttpUrlOverride =
    typeof overrides.url === 'string' && /^https?:\/\//i.test(overrides.url.trim());

  let server = null;
  let serve = null;

  if (overrides.server !== undefined) {
    server = normalizeServerConfig(overrides.server, process.cwd(), configPath);
  } else if (overrides.serve !== undefined) {
    serve = normalizeServeConfig(overrides.serve, process.cwd(), configPath);
  } else if (!hasExplicitHttpUrlOverride) {
    server = normalizeServerConfig(parsed.server, configDir, configPath);
    serve = normalizeServeConfig(parsed.serve, configDir, configPath);
  }

  if (server && serve) {
    throw new Error(`Config in ${configPath} cannot specify both "server" and "serve". Choose one.`);
  }

  const rawUrl = overrides.url !== undefined ? overrides.url : parsed.url;
  let resolvedUrl;

  if (serve) {
    if (rawUrl !== undefined && rawUrl !== null) {
      if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
        throw new Error(`Invalid "url" field in ${configPath}.`);
      }
      resolvedUrl = rawUrl.trim();
    } else {
      resolvedUrl = '/';
    }
  } else {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      throw new Error(`Missing or invalid "url" field in ${configPath}.`);
    }

    const trimmedUrl = rawUrl.trim();
    const urlBaseDir = overrides.url !== undefined ? process.cwd() : configDir;

    if (!server && isLocalFileReference(trimmedUrl)) {
      const localTarget = path.resolve(urlBaseDir, trimmedUrl);
      serve = {
        dir: path.dirname(localTarget),
        port: 0,
        spa: false,
      };
      resolvedUrl = `/${path.basename(localTarget)}`;
    } else {
      try {
        new URL(trimmedUrl);
      } catch {
        throw new Error(`Invalid "url" in ${configPath}: "${trimmedUrl}" is not a valid URL.`);
      }
      resolvedUrl = trimmedUrl;
    }
  }

  if (!Array.isArray(parsed.steps)) {
    throw new Error(`Missing or invalid "steps" array in ${configPath}.`);
  }

  const steps = parsed.steps.map((step, index) => validateStep(step, index));

  const viewport = {
    width: parsed.viewport?.width ?? DEFAULTS.viewport.width,
    height: parsed.viewport?.height ?? DEFAULTS.viewport.height,
  };

  if (
    !Number.isInteger(viewport.width) ||
    viewport.width <= 0 ||
    !Number.isInteger(viewport.height) ||
    viewport.height <= 0
  ) {
    throw new Error('Viewport "width" and "height" must be positive integers.');
  }

  const output = overrides.out ?? parsed.output ?? DEFAULTS.output;
  const ext = path.extname(output).toLowerCase();
  if (ext !== '.gif' && ext !== '.mp4') {
    throw new Error(
      `Unsupported output format "${ext || '(none)'}" for "${output}". Output path must end with .gif or .mp4.`
    );
  }

  const fps = overrides.fps !== undefined ? Number(overrides.fps) : (parsed.fps ?? DEFAULTS.fps);
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`Invalid fps value "${fps}". Expected a positive number.`);
  }

  const outputWidth =
    overrides.width !== undefined ? Number(overrides.width) : viewport.width;
  if (!Number.isInteger(outputWidth) || outputWidth <= 0) {
    throw new Error(`Invalid width value "${outputWidth}". Expected a positive integer.`);
  }

  const cursor = overrides.cursor !== undefined ? overrides.cursor : (parsed.cursor ?? DEFAULTS.cursor);
  const trimStart = parsed.trim_start ?? DEFAULTS.trim_start;
  const timeout = parsed.timeout ?? DEFAULTS.timeout;
  const rawFrame = overrides.frame !== undefined ? overrides.frame : (parsed.frame ?? DEFAULTS.frame);
  const frame = normalizeFrameConfig(rawFrame, configPath);
  const rawZoom = overrides.zoom !== undefined ? overrides.zoom : (parsed.zoom ?? DEFAULTS.zoom);
  const zoom = normalizeZoomValue(rawZoom, '"zoom"');
  const showKeys = parsed.showKeys ?? parsed.show_keys ?? DEFAULTS.showKeys;

  return {
    configPath: resolvedConfigPath,
    url: resolvedUrl,
    server,
    serve,
    output: path.resolve(configDir, output),
    outputDisplay: output,
    format: ext.slice(1),
    viewport,
    outputWidth,
    fps,
    cursor: Boolean(cursor),
    trim_start: Boolean(trimStart),
    background: parsed.background ?? DEFAULTS.background,
    frame,
    zoom,
    showKeys: Boolean(showKeys),
    timeout,
    headed: Boolean(overrides.headed),
    steps,
  };
}
