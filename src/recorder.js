import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { cursorInitScript } from './cursor.js';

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

async function executeStep(page, step, timeout) {
  const { action, value } = step;

  switch (action) {
    case 'wait': {
      await page.waitForTimeout(value);
      break;
    }

    case 'goto': {
      await page.goto(value, { waitUntil: 'networkidle', timeout: Math.max(timeout, 15000) });
      await page.waitForTimeout(200);
      break;
    }

    case 'hover': {
      await moveCursorToLocator(page, value, timeout);
      break;
    }

    case 'click': {
      const selector = typeof value === 'string' ? value : value.selector;
      const button = typeof value === 'object' && value.button ? value.button : 'left';
      await moveCursorToLocator(page, selector, timeout);
      await page.mouse.down({ button });
      await page.waitForTimeout(75);
      await page.mouse.up({ button });
      break;
    }

    case 'type': {
      const text = typeof value === 'string' ? value : value.text;
      const selector = typeof value === 'object' ? value.selector : undefined;
      const delay = typeof value === 'object' && value.delay !== undefined ? value.delay : 50;

      if (selector) {
        await moveCursorToLocator(page, selector, timeout);
        await page.mouse.down();
        await page.waitForTimeout(50);
        await page.mouse.up();
      }
      await page.keyboard.type(text, { delay });
      break;
    }

    case 'press': {
      await page.keyboard.press(value);
      break;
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
      break;
    }

    default:
      throw new Error(`Unsupported step action: "${action}"`);
  }
}

export async function recordDemo(config, { onProgress } = {}) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-'));
  let browser;
  let context;

  try {
    try {
      browser = await chromium.launch({
        headless: !config.headed,
      });
    } catch (err) {
      const msg = err?.message || '';
      if (
        msg.includes("Executable doesn't exist") ||
        msg.includes('browserType.launch') ||
        msg.includes('chromium')
      ) {
        throw new Error(
          `Chromium binary not found for Playwright.\nRun "npx playwright install chromium" and try again.\nOriginal error: ${msg}`
        );
      }
      throw err;
    }

    const contextStartTime = Date.now();
    context = await browser.newContext({
      viewport: config.viewport,
      recordVideo: {
        dir: tempDir,
        size: config.viewport,
      },
    });

    if (config.cursor) {
      await context.addInitScript(cursorInitScript);
    }

    const page = await context.newPage();
    page.setDefaultTimeout(config.timeout);

    if (onProgress) onProgress(`Loading ${config.url}`);
    await page.goto(config.url, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(250);

    const actionStartTime = Date.now();
    const trimOffsetSeconds = config.trim_start
      ? Math.max(0, (actionStartTime - contextStartTime) / 1000)
      : 0;

    // Place initial cursor cleanly near center-top-left once page is visible
    if (config.cursor) {
      await page.mouse.move(
        Math.round(config.viewport.width * 0.5),
        Math.round(config.viewport.height * 0.5),
        { steps: 1 }
      );
    }

    for (let i = 0; i < config.steps.length; i++) {
      const step = config.steps[i];
      const target = getStepTargetDescription(step);
      if (onProgress) {
        onProgress(`Executing step ${i + 1}/${config.steps.length}: ${step.action}${target ? ` (${target})` : ''}`);
      }
      try {
        await executeStep(page, step, config.timeout);
      } catch (err) {
        const selectorInfo = target ? ` on "${target}"` : '';
        throw new Error(
          `Step ${i + 1} (${step.action}${selectorInfo}) failed: ${err.message}`
        );
      }
    }

    const video = page.video();
    await context.close();
    context = null;

    const rawVideoPath = await video.path();
    return {
      rawVideoPath,
      tempDir,
      trimOffsetSeconds,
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
