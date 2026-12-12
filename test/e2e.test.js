import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { runBroll } from '../src/index.js';

const HTML = `<!DOCTYPE html>
<html>
  <head><title>broll e2e</title></head>
  <body style="height: 1600px; font-family: sans-serif; padding: 32px;">
    <h1>Test App</h1>
    <input name="q" placeholder="Type here" />
    <button id="go" type="button">Submit</button>
    <p id="out"></p>
    <script>
      document.getElementById('go').addEventListener('click', () => {
        document.getElementById('out').textContent = document.querySelector('input').value;
      });
    </script>
  </body>
</html>`;

async function hasBrowser() {
  try {
    await fs.access(chromium.executablePath());
    return true;
  } catch {
    for (const channel of ['chrome', 'msedge']) {
      try {
        const b = await chromium.launch({ headless: true, channel });
        await b.close();
        return true;
      } catch {
        // try next
      }
    }
    return false;
  }
}

test('e2e: records local server to GIF and MP4 and reports selector timeout', async (t) => {
  if (!(await hasBrowser())) {
    t.skip('No Chromium/Chrome browser available');
    return;
  }

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(HTML);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-e2e-'));

  try {
    const yamlPath = path.join(tmpDir, 'demo.yaml');
    await fs.writeFile(
      yamlPath,
      `
url: "${baseUrl}"
output: "./out/test.gif"
viewport:
  width: 640
  height: 360
fps: 12
cursor: true
trim_start: true
steps:
  - wait: 100
  - hover: "h1"
  - click: "input[name='q']"
  - type:
      text: "hello"
      delay: 20
  - press: "Tab"
  - scroll:
      y: 120
      duration: 200
  - click: "#go"
  - wait: 150
`,
      'utf8'
    );

    const gifResult = await runBroll(yamlPath);
    assert.equal(gifResult.format, 'gif');
    assert.ok(gifResult.sizeBytes > 1000, 'GIF should be non-empty');
    const gifHeader = (await fs.readFile(gifResult.outputPath)).subarray(0, 6).toString('ascii');
    assert.ok(gifHeader === 'GIF89a' || gifHeader === 'GIF87a');

    const mp4Result = await runBroll(yamlPath, {
      out: path.join(tmpDir, 'out/test.mp4'),
      fps: 24,
      width: 480,
      cursor: false,
    });
    assert.equal(mp4Result.format, 'mp4');
    assert.ok(mp4Result.sizeBytes > 1000, 'MP4 should be non-empty');

    const badYamlPath = path.join(tmpDir, 'bad.yaml');
    await fs.writeFile(
      badYamlPath,
      `
url: "${baseUrl}"
timeout: 400
steps:
  - click: "#does-not-exist"
`,
      'utf8'
    );
    await assert.rejects(
      () => runBroll(badYamlPath),
      /Step 1 \(click on "#does-not-exist"\) failed/
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
    await new Promise((resolve) => server.close(resolve));
  }
});

test('e2e: built-in static serve and managed server auto-start/stop', async (t) => {
  if (!(await hasBrowser())) {
    t.skip('No Chromium/Chrome browser available');
    return;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-srv-'));
  try {
    // 1. Static serve mode
    const distDir = path.join(tmpDir, 'dist');
    await fs.mkdir(distDir);
    await fs.writeFile(path.join(distDir, 'index.html'), HTML, 'utf8');

    const staticYaml = path.join(tmpDir, 'static.yaml');
    await fs.writeFile(
      staticYaml,
      `
serve: "./dist"
output: "./out/static.gif"
viewport:
  width: 640
  height: 360
fps: 12
frame:
  theme: "aurora"
  padding: 24
  urlBar: true
zoom: 1.3
showKeys: true
steps:
  - hover: "h1"
    caption: "Hover heading"
  - click: "input[name='q']"
  - type:
      text: "hi"
      delay: 20
  - press: "Enter"
  - click: "#go"
  - wait: 100
`,
      'utf8'
    );
    const staticResult = await runBroll(staticYaml);
    assert.ok(staticResult.sizeBytes > 1000);

    const staticMp4 = await runBroll(staticYaml, {
      out: path.join(tmpDir, 'out/static.mp4'),
    });
    assert.ok(staticMp4.sizeBytes > 1000);

    // 2. Managed server mode
    const managedPort = 44719;
    const serverScript = path.join(tmpDir, 'dev-server.mjs');
    await fs.writeFile(
      serverScript,
      `
import http from 'node:http';
const s = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(${JSON.stringify(HTML)});
});
s.listen(${managedPort}, '127.0.0.1');
`,
      'utf8'
    );

    const managedYaml = path.join(tmpDir, 'managed.yaml');
    await fs.writeFile(
      managedYaml,
      `
server: "node dev-server.mjs"
url: "http://127.0.0.1:${managedPort}"
output: "./out/managed.gif"
viewport:
  width: 640
  height: 360
fps: 12
steps:
  - hover: "h1"
  - wait: 100
`,
      'utf8'
    );

    const managedResult = await runBroll(managedYaml);
    assert.ok(managedResult.sizeBytes > 1000);

    // Verify managed server was stopped after runBroll completed
    await assert.rejects(
      () => fetch(`http://127.0.0.1:${managedPort}`),
      /fetch failed|ECONNREFUSED/
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
