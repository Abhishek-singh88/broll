import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import { detectProjectSetup } from './init.js';
import { launchBrowser } from './recorder.js';
import { startManagedServer, startStaticServer } from './server.js';

function recorderBrowserScript() {
  if (window.__brollRecorderActive) return;
  window.__brollRecorderActive = true;

  function escapeAttr(val) {
    return String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function isUniqueSelector(sel) {
    try {
      return document.querySelectorAll(sel).length === 1;
    } catch {
      return false;
    }
  }

  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return null;

    const testId = el.getAttribute('data-testid') || el.getAttribute('data-test');
    if (testId) {
      const attr = el.hasAttribute('data-testid') ? 'data-testid' : 'data-test';
      const sel = `[${attr}="${escapeAttr(testId)}"]`;
      if (isUniqueSelector(sel)) return sel;
    }

    if (el.id && /^[a-zA-Z][\w-]*$/.test(el.id)) {
      const sel = `#${el.id}`;
      if (isUniqueSelector(sel)) return sel;
    }

    const tag = el.tagName.toLowerCase();
    for (const attr of ['name', 'aria-label', 'placeholder']) {
      const val = el.getAttribute(attr);
      if (val && val.length <= 60) {
        const sel = `${tag}[${attr}="${escapeAttr(val)}"]`;
        if (isUniqueSelector(sel)) return sel;
      }
    }

    if (tag === 'button' || tag === 'a') {
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text && text.length <= 36 && !text.includes("'") && !text.includes('\n')) {
        const matching = [...document.querySelectorAll(tag)].filter(
          (node) => (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim() === text
        );
        if (matching.length === 1) {
          return `${tag}:has-text('${text}')`;
        }
      }
    }

    const parts = [];
    let current = el;
    while (current && current.nodeType === 1 && current !== document.body && parts.length < 4) {
      const curTag = current.tagName.toLowerCase();
      if (current.id && /^[a-zA-Z][\w-]*$/.test(current.id)) {
        parts.unshift(`#${current.id}`);
        break;
      }
      const parent = current.parentElement;
      if (parent) {
        const siblings = [...parent.children].filter((c) => c.tagName === current.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(current) + 1;
          parts.unshift(`${curTag}:nth-of-type(${idx})`);
        } else {
          parts.unshift(curTag);
        }
      } else {
        parts.unshift(curTag);
      }
      current = parent;
    }

    return parts.join(' > ') || tag;
  }

  function findInteractiveTarget(target) {
    if (!target || target.nodeType !== 1) return null;
    if (target.closest('[data-broll-ignore="true"]')) return null;
    return (
      target.closest('button, a, input, textarea, select, [role="button"], [contenteditable="true"]') ||
      target
    );
  }

  let activeInputSelector = null;
  let activeInputTimer = null;

  function flushActiveInput(el) {
    if (!el) return;
    const selector = buildSelector(el);
    const text = el.isContentEditable ? el.innerText : el.value;
    if (selector && typeof text === 'string' && text.length > 0) {
      window.__brollPushEvent({
        type: 'type',
        selector,
        text,
        ts: Date.now(),
      });
    }
    activeInputSelector = null;
  }

  window.addEventListener(
    'click',
    (event) => {
      const el = findInteractiveTarget(event.target);
      if (!el) return;
      const selector = buildSelector(el);
      if (!selector) return;
      const tag = el.tagName.toLowerCase();
      const isTextInput =
        tag === 'textarea' ||
        el.isContentEditable ||
        (tag === 'input' && !['submit', 'button', 'checkbox', 'radio'].includes((el.type || 'text').toLowerCase()));

      window.__brollPushEvent({
        type: 'click',
        selector,
        isTextInput,
        ts: Date.now(),
      });
    },
    true
  );

  window.addEventListener(
    'input',
    (event) => {
      const el = event.target;
      if (!el || el.closest?.('[data-broll-ignore="true"]')) return;
      activeInputSelector = el;
      if (activeInputTimer) clearTimeout(activeInputTimer);
      activeInputTimer = setTimeout(() => flushActiveInput(el), 450);
    },
    true
  );

  window.addEventListener(
    'keydown',
    (event) => {
      if (!['Enter', 'Escape', 'Tab'].includes(event.key)) return;
      if (event.target?.closest?.('[data-broll-ignore="true"]')) return;
      if (activeInputSelector) {
        if (activeInputTimer) clearTimeout(activeInputTimer);
        flushActiveInput(activeInputSelector);
      }
      window.__brollPushEvent({
        type: 'press',
        key: event.key,
        ts: Date.now(),
      });
    },
    true
  );

  let lastScrollY = window.scrollY;
  let scrollTimer = null;
  window.addEventListener(
    'scroll',
    () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        const deltaY = Math.round(window.scrollY - lastScrollY);
        lastScrollY = window.scrollY;
        if (Math.abs(deltaY) >= 40) {
          window.__brollPushEvent({
            type: 'scroll',
            y: deltaY,
            ts: Date.now(),
          });
        }
      }, 260);
    },
    { passive: true }
  );

  function mountBadge() {
    if (!document.body || document.getElementById('broll-rec-badge')) return;
    const badge = document.createElement('div');
    badge.id = 'broll-rec-badge';
    badge.setAttribute('data-broll-ignore', 'true');
    badge.textContent = '● Recording broll — close browser window to save YAML';
    Object.assign(badge.style, {
      position: 'fixed',
      top: '12px',
      right: '12px',
      zIndex: '2147483647',
      background: 'rgba(15, 23, 42, 0.9)',
      color: '#f8fafc',
      border: '1px solid rgba(239, 68, 68, 0.65)',
      borderRadius: '999px',
      padding: '6px 14px',
      fontSize: '12px',
      fontFamily: 'system-ui, sans-serif',
      fontWeight: '600',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
      pointerEvents: 'none',
    });
    document.body.appendChild(badge);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountBadge, { once: true });
  } else {
    mountBadge();
  }
}

export function coalesceRecordedEvents(events) {
  if (!events || events.length === 0) {
    return [{ wait: 600 }, { hover: 'body' }, { wait: 800 }];
  }

  const normalized = [];
  for (let i = 0; i < events.length; i++) {
    const evt = events[i];
    const next = events[i + 1];

    // Merge clicking a text input directly followed by typing into that same input
    if (
      evt.type === 'click' &&
      evt.isTextInput &&
      next &&
      next.type === 'type' &&
      next.selector === evt.selector
    ) {
      continue;
    }

    // Coalesce consecutive scroll events in the same gesture
    const prev = normalized[normalized.length - 1];
    if (evt.type === 'scroll' && prev && prev.type === 'scroll' && evt.ts - prev.ts < 1200) {
      prev.y += evt.y;
      prev.ts = evt.ts;
      continue;
    }

    // Deduplicate identical consecutive type events on same selector (keep final text)
    if (evt.type === 'type' && prev && prev.type === 'type' && prev.selector === evt.selector) {
      prev.text = evt.text;
      prev.ts = evt.ts;
      continue;
    }

    normalized.push({ ...evt });
  }

  const steps = [{ wait: 500 }];
  let lastTs = normalized[0]?.ts || 0;

  for (const evt of normalized) {
    const gap = Math.round((evt.ts - lastTs) / 50) * 50;
    if (gap >= 250) {
      steps.push({ wait: Math.min(1800, gap) });
    }
    lastTs = evt.ts;

    if (evt.type === 'click') {
      steps.push({ click: evt.selector });
    } else if (evt.type === 'type') {
      steps.push({
        type: {
          selector: evt.selector,
          text: evt.text,
          delay: 55,
        },
      });
    } else if (evt.type === 'press') {
      steps.push({ press: evt.key });
    } else if (evt.type === 'scroll') {
      steps.push({
        scroll: {
          y: evt.y,
          duration: 500,
        },
      });
    }
  }

  steps.push({ wait: 1000 });
  return steps;
}

async function resolveRecordTarget(target, options, cwd) {
  if (options.serve) {
    return {
      serve: { dir: path.resolve(cwd, options.serve), port: 0, spa: true },
      url: target || '/',
      yamlServe: options.serve,
      yamlUrl: target || '/',
      yamlServer: null,
    };
  }

  if (options.server) {
    if (!target) {
      throw new Error('When using --server, please pass the target URL (e.g. http://localhost:3000).');
    }
    return {
      server: { command: options.server, cwd, readyTimeout: 30000, readyUrl: null },
      url: target,
      yamlServer: options.server,
      yamlUrl: target,
      yamlServe: null,
    };
  }

  if (!target) {
    const detected = await detectProjectSetup(cwd);
    if (detected.kind === 'server') {
      return {
        server: { command: detected.server, cwd, readyTimeout: 30000, readyUrl: null },
        url: detected.url,
        yamlServer: detected.server,
        yamlUrl: detected.url,
        yamlServe: null,
      };
    }
    if (detected.kind === 'static') {
      return {
        serve: { dir: path.resolve(cwd, detected.serve), port: 0, spa: true },
        url: detected.url,
        yamlServe: detected.serve,
        yamlUrl: detected.url,
        yamlServer: null,
      };
    }
    return {
      url: 'https://example.com',
      yamlUrl: 'https://example.com',
      yamlServer: null,
      yamlServe: null,
    };
  }

  if (/^https?:\/\//i.test(target)) {
    return {
      url: target,
      yamlUrl: target,
      yamlServer: null,
      yamlServe: null,
    };
  }

  const resolved = path.resolve(cwd, target);
  const stat = await fs.stat(resolved);
  if (stat.isDirectory()) {
    return {
      serve: { dir: resolved, port: 0, spa: true },
      url: '/',
      yamlServe: target,
      yamlUrl: '/',
      yamlServer: null,
    };
  }
  return {
    serve: { dir: path.dirname(resolved), port: 0, spa: false },
    url: `/${path.basename(resolved)}`,
    yamlServe: path.relative(cwd, path.dirname(resolved)) || '.',
    yamlUrl: `/${path.basename(resolved)}`,
    yamlServer: null,
  };
}

export async function recordInteractiveDemo(target, options = {}) {
  const cwd = process.cwd();
  const outYamlPath = path.resolve(cwd, options.out || 'demo.yaml');
  const outputAsset = options.output || './assets/demo.gif';
  const plan = await resolveRecordTarget(target, options, cwd);

  let activeServer = null;
  let browser = null;
  let openUrl = plan.url;

  try {
    if (plan.serve) {
      activeServer = await startStaticServer(plan.serve, plan.url);
      openUrl = activeServer.url;
    } else if (plan.server) {
      activeServer = await startManagedServer(plan.server, plan.url, {
        onProgress: options.onProgress,
      });
    }

    if (options.onProgress) {
      options.onProgress(`Opening ${openUrl} in Chrome (close browser window when finished)...`);
    }

    browser = await launchBrowser(false);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });

    const recordedEvents = [];
    await context.exposeFunction('__brollPushEvent', (evt) => {
      recordedEvents.push(evt);
    });
    await context.addInitScript(recorderBrowserScript);

    const page = await context.newPage();
    await page.goto(openUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    await new Promise((resolve) => {
      const onSigint = () => {
        process.off('SIGINT', onSigint);
        resolve();
      };
      process.on('SIGINT', onSigint);
      page.once('close', () => {
        process.off('SIGINT', onSigint);
        resolve();
      });
      browser.once('disconnected', () => {
        process.off('SIGINT', onSigint);
        resolve();
      });
    });

    const steps = coalesceRecordedEvents(recordedEvents);
    const doc = {};
    if (plan.yamlServer) doc.server = plan.yamlServer;
    if (plan.yamlServe) doc.serve = plan.yamlServe;
    doc.url = plan.yamlUrl;
    doc.output = outputAsset;
    doc.viewport = { width: 1280, height: 720 };
    doc.fps = 15;
    doc.cursor = true;
    doc.trim_start = true;
    if (options.frame !== 'none') {
      doc.frame = options.frame || 'aurora';
    }
    doc.zoom = options.zoom !== false;
    doc.steps = steps;

    const yamlText = YAML.stringify(doc);
    await fs.mkdir(path.dirname(outYamlPath), { recursive: true });
    await fs.writeFile(outYamlPath, yamlText, 'utf8');

    return {
      yamlPath: outYamlPath,
      stepCount: steps.length,
      rawEventCount: recordedEvents.length,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (activeServer) {
      await activeServer.stop().catch(() => {});
    }
  }
}
