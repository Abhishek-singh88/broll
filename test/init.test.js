import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initDemoConfig } from '../src/init.js';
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
