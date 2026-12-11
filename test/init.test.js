import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { detectProjectSetup, initDemoConfig } from '../src/init.js';
import { parseConfig } from '../src/parser.js';

test('initDemoConfig creates a valid demo.yaml and refuses overwrite', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-init-'));
  try {
    const created = await initDemoConfig(dir, 'demo.yaml');
    assert.equal(created, path.join(dir, 'demo.yaml'));
    const parsed = await parseConfig(created);
    assert.equal(parsed.url, 'https://example.com');
    assert.ok(parsed.steps.length > 0);

    await assert.rejects(() => initDemoConfig(dir, 'demo.yaml'), /already exists/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('detectProjectSetup auto-detects Vite + pnpm, Next.js, and static dist folders', async () => {
  const viteDir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-vite-'));
  const nextDir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-next-'));
  const staticDir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-static-'));

  try {
    await fs.writeFile(path.join(viteDir, 'pnpm-lock.yaml'), '', 'utf8');
    await fs.writeFile(
      path.join(viteDir, 'package.json'),
      JSON.stringify({
        scripts: { dev: 'vite' },
        devDependencies: { vite: '^6.0.0' },
      }),
      'utf8'
    );
    const viteYaml = await initDemoConfig(viteDir, 'demo.yaml');
    const viteParsed = await parseConfig(viteYaml);
    assert.equal(viteParsed.server.command, 'pnpm dev');
    assert.equal(viteParsed.url, 'http://localhost:5173');

    await fs.writeFile(
      path.join(nextDir, 'package.json'),
      JSON.stringify({
        scripts: { dev: 'next dev -p 3005' },
        dependencies: { next: '^15.0.0' },
      }),
      'utf8'
    );
    const nextSetup = await detectProjectSetup(nextDir);
    assert.equal(nextSetup.kind, 'server');
    assert.equal(nextSetup.server, 'npm run dev');
    assert.equal(nextSetup.url, 'http://localhost:3005');

    await fs.mkdir(path.join(staticDir, 'dist'));
    await fs.writeFile(path.join(staticDir, 'dist', 'index.html'), '<h1>Hi</h1>', 'utf8');
    const staticYaml = await initDemoConfig(staticDir, 'demo.yaml');
    const staticParsed = await parseConfig(staticYaml);
    assert.equal(staticParsed.serve.dir, path.join(staticDir, 'dist'));
    assert.equal(staticParsed.url, '/');
  } finally {
    await fs.rm(viteDir, { recursive: true, force: true });
    await fs.rm(nextDir, { recursive: true, force: true });
    await fs.rm(staticDir, { recursive: true, force: true });
  }
});
