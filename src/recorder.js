import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { cursorInitScript } from './cursor.js';
import { renderFrameAssets } from './frame.js';

function getStepTargetDescription(step) {
  const { action, value } = step;
  if (action === 'hover' || action === 'goto' || action === 'press') {
    return String(value);
  }
  if (action === 'click') {
    return typeof value === 'string' ? value : value.selector;
  }
  if (action === 'type') {
    return typeof value === 'string' ? '(focused element)' : value.selector || '(focused element)';
  }
  if (action === 'scroll') {
    return value.selector || 'window';
  }
  return '';
}

async function moveCursorToLocator(page, selector, timeout) {
  const locator = page.locator(selector).first();
  await locator.waitFor({ state: 'visible', timeout });
  await locator.scrollIntoViewIfNeeded({ timeout });
  const box = await locator.boundingBox({ timeout });
  if (!box) {
    throw new Error(`Could not determine bounding box for selector "${selector}".`);
  }
  const targetX = box.x + box.width / 2;
  const targetY = box.y + box.height / 2;
  await page.mouse.move(targetX, targetY, { steps: 18 });
  return { locator, x: targetX, y: targetY };
}

async function executeStep(page, step, timeout, options = {}) {
  const { action, value } = step;

  switch (action) {
    case 'wait': {
      await page.waitForTimeout(value);
      return null;
    }

    case 'goto': {
      await page.goto(value, { waitUntil: 'networkidle', timeout: Math.max(timeout, 15000) });
      await page.waitForTimeout(200);
      return null;
    }

    case 'hover': {
      const pos = await moveCursorToLocator(page, value, timeout);
      return { x: pos.x, y: pos.y };
    }

    case 'click': {
      const selector = typeof value === 'string' ? value : value.selector;
      const button = typeof value === 'object' && value.button ? value.button : 'left';
      const pos = await moveCursorToLocator(page, selector, timeout);
      await page.mouse.down({ button });
      await page.waitForTimeout(75);
      await page.mouse.up({ button });
      return { x: pos.x, y: pos.y };
    }

    case 'type': {
      const text = typeof value === 'string' ? value : value.text;
      const selector = typeof value === 'object' ? value.selector : undefined;
      const delay = typeof value === 'object' && value.delay !== undefined ? value.delay : 50;
      let pos = null;

      if (selector) {
        pos = await moveCursorToLocator(page, selector, timeout);
        await page.mouse.down();
        await page.waitForTimeout(50);
        await page.mouse.up();
      }
      await page.keyboard.type(text, { delay });
      return pos ? { x: pos.x, y: pos.y } : null;
    }

    case 'press': {
      if (options.showKeys) {
        await page.evaluate((k) => window.__brollShowKey?.(k), value).catch(() => {});
      }
      await page.keyboard.press(value);
      return null;
    }

    case 'scroll': {
      const x = value.x ?? 0;
      const y = value.y ?? 0;
      const duration = value.duration ?? 500;
      const selector = value.selector;

      if (selector) {
        const locator = page.locator(selector).first();
        await locator.waitFor({ state: 'visible', timeout });
        await locator.evaluate(
          (el, { dx, dy }) => {
            el.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
          },
          { dx: x, dy: y }
        );
      } else {
        await page.evaluate(
          ({ dx, dy }) => {
            window.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
          },
          { dx: x, dy: y }
        );
      }

      if (duration > 0) {
        await page.waitForTimeout(duration);
      }
      return null;
    }

    default:
      throw new Error(`Unsupported step action: "${action}"`);
  }
}

function mergeZoomEvents(events) {
  if (events.length <= 1) return events;
  const merged = [];
  for (const evt of events) {
    const prev = merged[merged.length - 1];
    if (prev && evt.startSec <= prev.endSec + 0.25) {
      prev.endSec = Math.max(prev.endSec, evt.endSec);
      prev.factor = Math.max(prev.factor, evt.factor);
      prev.x = evt.x;
      prev.y = evt.y;
    } else {
      merged.push({ ...evt });
    }
  }
  return merged;
}

export async function launchBrowser(headless) {
  const envExecutable = process.env.BROLL_CHROMIUM_PATH;
  if (envExecutable) {
    return chromium.launch({ headless, executablePath: envExecutable });
  }

  const attempts = [
    { label: 'Playwright Chromium', options: { headless } },
    { label: 'Google Chrome', options: { headless, channel: 'chrome' } },
    { label: 'Microsoft Edge', options: { headless, channel: 'msedge' } },
  ];

  let lastErr;
  for (const attempt of attempts) {
    try {
      return await chromium.launch(attempt.options);
    } catch (err) {
      lastErr = err;
      const msg = err?.message || '';
      const isMissingBrowser =
        msg.includes("Executable doesn't exist") ||
        msg.includes('not installed') ||
        msg.includes('Chromium distribution') ||
        msg.includes('ENOENT');
      if (!isMissingBrowser) {
        throw err;
      }
    }
  }

  const firstLine = (lastErr?.message || '').split('\n')[0];
  throw new Error(
    `No Chromium/Chrome browser found.\nInstall Google Chrome, or run "npx playwright-core install chromium" (or "npx playwright install chromium") and try again.\n(${firstLine})`
  );
}

export async function recordDemo(config, { onProgress } = {}) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-'));
  let browser;
  let context;

  try {
    browser = await launchBrowser(!config.headed);

    const contextStartTime = Date.now();
    context = await browser.newContext({
      viewport: config.viewport,
      recordVideo: {
        dir: tempDir,
        size: config.viewport,
      },
    });

    await context.addInitScript(cursorInitScript, { cursor: config.cursor });

    let page;
    try {
      page = await context.newPage();
    } catch (err) {
      const msg = err?.message || '';
      if (msg.includes('Video rendering requires ffmpeg binary')) {
        throw new Error(
          'Playwright video capture requires its ffmpeg helper (~2 MB).\nRun "npx playwright-core install ffmpeg" once and try again.'
        );
      }
      throw err;
    }
    page.setDefaultTimeout(config.timeout);

    if (onProgress) onProgress(`Loading ${config.url}`);
    try {
      await page.goto(config.url, { waitUntil: 'networkidle', timeout: 30000 });
    } catch (err) {
      const msg = err?.message || '';
      if (msg.includes('ERR_CONNECTION_REFUSED') || msg.includes('ERR_CONNECTION_RESET')) {
        throw new Error(
          `Could not connect to ${config.url}. Start your dev server first, or add \`server: "npm run dev"\` / \`serve: "./dist"\` to your YAML config.`
        );
      }
      throw err;
    }
    await page.waitForTimeout(250);

    const actionStartTime = Date.now();
    const trimOffsetSeconds = config.trim_start
      ? Math.max(0, (actionStartTime - contextStartTime) / 1000)
      : 0;
    const videoOriginTime = config.trim_start ? actionStartTime : contextStartTime;

    // Place initial cursor cleanly near center once page is visible
    if (config.cursor) {
      await page.mouse.move(
        Math.round(config.viewport.width * 0.5),
        Math.round(config.viewport.height * 0.5),
        { steps: 1 }
      );
    }

    const rawZoomEvents = [];
    let lastFocusPoint = {
      x: config.viewport.width / 2,
      y: config.viewport.height / 2,
    };

    for (let i = 0; i < config.steps.length; i++) {
      const step = config.steps[i];
      const target = getStepTargetDescription(step);
      if (onProgress) {
        onProgress(`Executing step ${i + 1}/${config.steps.length}: ${step.action}${target ? ` (${target})` : ''}`);
      }

      if (step.caption !== undefined) {
        await page
          .evaluate((text) => window.__brollSetCaption?.(text), step.caption || '')
          .catch(() => {});
      }

      const stepStartSec = Math.max(0, (Date.now() - videoOriginTime) / 1000);
      let pos = null;
      try {
        pos = await executeStep(page, step, config.timeout, {
          showKeys: config.showKeys,
        });
      } catch (err) {
        const selectorInfo = target ? ` on "${target}"` : '';
        throw new Error(
          `Step ${i + 1} (${step.action}${selectorInfo}) failed: ${err.message}`
        );
      }
      const stepEndSec = Math.max(stepStartSec + 0.1, (Date.now() - videoOriginTime) / 1000);

      if (pos) {
        lastFocusPoint = pos;
      }

      const stepZoom =
        step.zoom !== undefined
          ? step.zoom
          : config.zoom && (step.action === 'click' || step.action === 'type')
            ? config.zoom
            : false;

      if (stepZoom) {
        const focus = pos || lastFocusPoint;
        rawZoomEvents.push({
          startSec: stepStartSec,
          endSec: Math.max(stepEndSec + 0.4, stepStartSec + 1.15),
          x: focus.x,
          y: focus.y,
          factor: stepZoom,
        });
      }
    }

    const video = page.video();
    await context.close();
    context = null;

    const rawVideoPath = await video.path();
    const zoomEvents = mergeZoomEvents(rawZoomEvents);

    let frameAssets = null;
    if (config.frame) {
      if (onProgress) onProgress('Rendering studio window frame...');
      const outW = config.outputWidth % 2 === 0 ? config.outputWidth : Math.max(2, config.outputWidth - 1);
      const rawOutH = Math.round(outW * (config.viewport.height / config.viewport.width));
      const outH = rawOutH % 2 === 0 ? rawOutH : Math.max(2, rawOutH - 1);
      frameAssets = await renderFrameAssets({
        browser,
        tempDir,
        videoWidth: outW,
        videoHeight: outH,
        frameConfig: config.frame,
        background: config.background,
        url: config.url,
      });
    }

    return {
      rawVideoPath,
      tempDir,
      trimOffsetSeconds,
      zoomEvents,
      frameAssets,
    };
  } catch (err) {
    if (context) {
      await context.close().catch(() => {});
    }
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
