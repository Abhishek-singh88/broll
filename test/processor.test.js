import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { processVideo, resolveFfmpegBinary } from '../src/processor.js';

const execFileAsync = promisify(execFile);

test('resolveFfmpegBinary restores +x permission when ffmpeg binary lacks execute bit', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-perm-'));
  const fakeBin = path.join(dir, 'ffmpeg');
  try {
    await fs.writeFile(fakeBin, '#!/bin/sh\nexit 0\n', { mode: 0o644 });
    const resolved = await resolveFfmpegBinary(fakeBin);
    assert.equal(resolved, fakeBin);
    await fs.access(fakeBin, fs.constants.X_OK);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('processVideo encodes a synthetic webm into palette-optimized GIF and H.264 MP4', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'broll-proc-'));
  const rawWebm = path.join(dir, 'raw.webm');
  const outGif = path.join(dir, 'out.gif');
  const outMp4 = path.join(dir, 'out.mp4');

  try {
    // Generate a 1.5s 640x360 synthetic testsrc2 webm video
    await execFileAsync(ffmpegStatic, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=15:duration=1.5',
      '-c:v',
      'libvpx',
      rawWebm,
    ]);

    const gifResult = await processVideo({
      rawVideoPath: rawWebm,
      outputPath: outGif,
      format: 'gif',
      fps: 12,
      width: 480,
      trimOffsetSeconds: 0.3,
      background: '#111827',
    });

    assert.ok(gifResult.sizeBytes > 1000);
    const gifHeader = (await fs.readFile(outGif)).subarray(0, 6).toString('ascii');
    assert.ok(gifHeader === 'GIF89a' || gifHeader === 'GIF87a');

    const mp4Result = await processVideo({
      rawVideoPath: rawWebm,
      outputPath: outMp4,
      format: 'mp4',
      fps: 30,
      width: 481,
      trimOffsetSeconds: 0.2,
    });
    assert.ok(mp4Result.sizeBytes > 1000);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
