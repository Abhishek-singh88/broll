import fs from 'node:fs/promises';
import { parseConfig } from './parser.js';
import { recordDemo } from './recorder.js';
import { processVideo } from './processor.js';
import { startManagedServer, startStaticServer } from './server.js';

export async function runBroll(configPath, overrides = {}, hooks = {}) {
  const { onStep } = hooks;

  if (onStep) onStep('parse', 'Validating configuration...');
  const config = await parseConfig(configPath, overrides);

  let activeServer = null;
  let recordingConfig = config;

  try {
    if (config.serve) {
      if (onStep) onStep('server', `Serving ${config.serve.dir}...`);
      activeServer = await startStaticServer(config.serve, config.url);
      recordingConfig = { ...config, url: activeServer.url };
    } else if (config.server) {
      activeServer = await startManagedServer(config.server, config.url, {
        onProgress: (msg) => {
          if (onStep) onStep('server', msg);
        },
      });
    }

    if (onStep) onStep('record', `Recording ${recordingConfig.url}...`);
    const {
      rawVideoPath,
      tempDir,
      trimOffsetSeconds,
      zoomEvents,
      frameAssets,
    } = await recordDemo(recordingConfig, {
      onProgress: (msg) => {
        if (onStep) onStep('record', msg);
      },
    });

    try {
      if (onStep) onStep('encode', `Encoding ${recordingConfig.format.toUpperCase()}...`);
      const result = await processVideo({
        rawVideoPath,
        outputPath: recordingConfig.output,
        format: recordingConfig.format,
        fps: recordingConfig.fps,
        width: recordingConfig.outputWidth,
        viewport: recordingConfig.viewport,
        trimOffsetSeconds,
        background: recordingConfig.background,
        zoomEvents,
        frameAssets,
      });

      return {
        ...result,
        format: recordingConfig.format,
        trimOffsetSeconds,
        exceedsGitHubLimit: recordingConfig.format === 'gif' && result.sizeMB > 10,
      };
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  } finally {
    if (activeServer) {
      await activeServer.stop().catch(() => {});
    }
  }
}
