import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseConfig } from '../src/parser.js';

async function withTempYaml(content, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-test-'));
  const filePath = path.join(dir, 'demo.yaml');
  await fs.writeFile(filePath, content, 'utf8');
  try {
    await fn(filePath, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('parseConfig applies defaults and resolves output relative to config file', async () => {
  await withTempYaml(
    `
url: "https://example.com"
steps:
  - wait: 500
  - hover: "h1"
  - click: "a"
`,
    async (filePath, dir) => {
      const config = await parseConfig(filePath);
      assert.equal(config.url, 'https://example.com');
      assert.equal(config.output, path.join(dir, 'demo.gif'));
      assert.equal(config.format, 'gif');
      assert.deepEqual(config.viewport, { width: 1280, height: 720 });
      assert.equal(config.fps, 15);
      assert.equal(config.cursor, true);
      assert.equal(config.trim_start, true);
      assert.equal(config.server, null);
      assert.equal(config.serve, null);
      assert.equal(config.steps.length, 3);
    }
  );
});

test('parseConfig applies CLI overrides', async () => {
  await withTempYaml(
    `
url: "http://localhost:3000"
output: "./out/demo.gif"
fps: 15
cursor: true
steps:
  - wait: 200
`,
    async (filePath, dir) => {
      const config = await parseConfig(filePath, {
        out: './custom/video.mp4',
        fps: '30',
        width: '960',
        cursor: false,
        headed: true,
      });
      assert.equal(config.output, path.join(dir, 'custom/video.mp4'));
      assert.equal(config.format, 'mp4');
      assert.equal(config.fps, 30);
      assert.equal(config.outputWidth, 960);
      assert.equal(config.cursor, false);
      assert.equal(config.headed, true);
    }
  );
});

test('parseConfig supports server, serve, local HTML path, and --url override', async () => {
  await withTempYaml(
    `
server: "npm run dev"
url: "http://localhost:5173"
steps:
  - wait: 100
`,
    async (filePath, dir) => {
      const config = await parseConfig(filePath);
      assert.deepEqual(config.server, {
        command: 'npm run dev',
        cwd: dir,
        readyTimeout: 30000,
        readyUrl: null,
      });
      assert.equal(config.serve, null);

      const overridden = await parseConfig(filePath, { url: 'https://staging.example.com' });
      assert.equal(overridden.url, 'https://staging.example.com');
      assert.equal(overridden.server, null);
    }
  );

  await withTempYaml(
    `
serve: "./dist"
steps:
  - wait: 100
`,
    async (filePath, dir) => {
      const config = await parseConfig(filePath);
      assert.deepEqual(config.serve, {
        dir: path.join(dir, 'dist'),
        port: 0,
        spa: true,
      });
      assert.equal(config.url, '/');
    }
  );

  await withTempYaml(
    `
url: "./showcase.html"
steps:
  - wait: 100
`,
    async (filePath, dir) => {
      const config = await parseConfig(filePath);
      assert.deepEqual(config.serve, {
        dir,
        port: 0,
        spa: false,
      });
      assert.equal(config.url, '/showcase.html');
    }
  );
});

test('parseConfig rejects missing url, invalid steps, or server+serve together', async () => {
  await withTempYaml(
    `
steps:
  - wait: 100
`,
    async (filePath) => {
      await assert.rejects(() => parseConfig(filePath), /Missing or invalid "url"/);
    }
  );

  await withTempYaml(
    `
url: "https://example.com"
steps:
  - unknown_action: 123
`,
    async (filePath) => {
      await assert.rejects(() => parseConfig(filePath), /Unsupported or missing action/);
    }
  );

  await withTempYaml(
    `
server: "npm run dev"
serve: "./dist"
url: "http://localhost:3000"
steps:
  - wait: 100
`,
    async (filePath) => {
      await assert.rejects(() => parseConfig(filePath), /cannot specify both "server" and "serve"/);
    }
  );
});

test('parseConfig supports frame themes, zoom, showKeys, and step captions', async () => {
  await withTempYaml(
    `
url: "https://example.com"
frame: "sunset"
zoom: true
showKeys: false
steps:
  - click: "a"
    caption: "Open link"
    zoom: 1.5
`,
    async (filePath) => {
      const config = await parseConfig(filePath);
      assert.deepEqual(config.frame, {
        theme: 'sunset',
        background: null,
        padding: 48,
        radius: 12,
        titlebar: true,
        urlBar: false,
        shadow: true,
      });
      assert.equal(config.zoom, 1.35);
      assert.equal(config.showKeys, false);
      assert.equal(config.steps[0].caption, 'Open link');
      assert.equal(config.steps[0].zoom, 1.5);

      const noFrame = await parseConfig(filePath, { frame: 'none', zoom: 1.6 });
      assert.equal(noFrame.frame, null);
      assert.equal(noFrame.zoom, 1.6);
    }
  );
});
