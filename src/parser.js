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

  return { action, value };
}

export async function parseConfig(configPath, overrides = {}) {
  const resolvedConfigPath = path.resolve(configPath);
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

  if (typeof parsed.url !== 'string' || !parsed.url.trim()) {
    throw new Error(`Missing or invalid "url" field in ${configPath}.`);
  }

  try {
    new URL(parsed.url);
  } catch {
    throw new Error(`Invalid "url" in ${configPath}: "${parsed.url}" is not a valid URL.`);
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

  return {
    configPath: resolvedConfigPath,
    url: parsed.url.trim(),
    output: path.resolve(path.dirname(resolvedConfigPath), output),
    outputDisplay: output,
    format: ext.slice(1),
    viewport,
    outputWidth,
    fps,
    cursor: Boolean(cursor),
    trim_start: Boolean(trimStart),
    background: parsed.background ?? DEFAULTS.background,
    timeout,
    headed: Boolean(overrides.headed),
    steps,
  };
}
