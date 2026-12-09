import fs from 'node:fs/promises';
import { parseConfig } from './parser.js';
import { recordDemo } from './recorder.js';
import { processVideo } from './processor.js';

export async function runBroll(configPath, overrides = {}, hooks = {}) {
  const { onStep } = hooks;

  if (onStep) onStep('parse', 'Validating configuration...');
  const config = await parseConfig(configPath, overrides);

  if (onStep) onStep('record', `Recording ${config.url}...`);
  const { rawVideoPath, tempDir, trimOffsetSeconds } = await recordDemo(config, {
    onProgress: (msg) => {
      if (onStep) onStep('record', msg);
    },
  });

  try {
    if (onStep) onStep('encode', `Encoding ${config.format.toUpperCase()}...`);
    const result = await processVideo({
      rawVideoPath,
      outputPath: config.output,
      format: config.format,
      fps: config.fps,
      width: config.outputWidth,
      trimOffsetSeconds,
      background: config.background,
    });

    return {
      ...result,
      format: config.format,
      trimOffsetSeconds,
      exceedsGitHubLimit: config.format === 'gif' && result.sizeMB > 10,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
