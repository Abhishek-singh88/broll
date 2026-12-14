import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';

function verifyExecutableRuns(binary) {
  return new Promise((resolve) => {
    const child = spawn(binary, ['-version'], { stdio: 'ignore' });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

export async function resolveFfmpegBinary(candidate = ffmpegStatic) {
  if (candidate) {
    try {
      await fs.access(candidate, fs.constants.F_OK);
      try {
        await fs.access(candidate, fs.constants.X_OK);
      } catch {
        if (process.platform !== 'win32') {
          await fs.chmod(candidate, 0o755).catch(() => {});
        }
      }
      if (await verifyExecutableRuns(candidate)) {
        return candidate;
      }
      // Fall back to system ffmpeg if candidate is corrupt/truncated; otherwise surface a clear error
      if (await verifyExecutableRuns('ffmpeg')) {
        return 'ffmpeg';
      }
      throw new Error(
        `Bundled ffmpeg binary is incomplete or corrupted at ${candidate}.\nClear your npx/ffmpeg cache (e.g. "rm -rf ~/.npm/_npx ~/.cache/ffmpeg-static-nodejs") and try again, or install system ffmpeg.`
      );
    } catch (err) {
      if (err.message.includes('Bundled ffmpeg binary is incomplete')) {
        throw err;
      }
      // Fall back to system ffmpeg
    }
  }
  return 'ffmpeg';
}

function runFfmpeg(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (err) => {
      if (err.code === 'ENOENT') {
        reject(
          new Error(
            'FFmpeg binary not found. Reinstall dependencies or ensure ffmpeg is available on PATH.'
          )
        );
      } else {
        reject(err);
      }
    });

    child.on('close', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        const tail = stderr.trim().split('\n').slice(-8).join('\n');
        const reason = code !== null ? `code ${code}` : `signal ${signal || 'unknown'}`;
        reject(new Error(`FFmpeg exited with ${reason}${tail ? `:\n${tail}` : ''}`));
      }
    });
  });
}

function buildBackgroundFilter(background) {
  if (!background || typeof background !== 'string') {
    return null;
  }
  const color = background.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color) || /^[a-zA-Z]+$/.test(color)) {
    // Add clean 48px studio padding around the viewport
    return `pad=iw+96:ih+96:48:48:color=${color}`;
  }
  return null;
}

function makeEven(n) {
  const rounded = Math.round(n);
  return rounded % 2 === 0 ? rounded : Math.max(2, rounded - 1);
}

function buildZoomFilters(zoomEvents, outW, outH, viewport) {
  if (!zoomEvents || zoomEvents.length === 0) {
    return [];
  }

  const vpW = viewport?.width || outW;
  const vpH = viewport?.height || outH;
  const ramp = 0.35;

  const envTerms = zoomEvents.map((evt) => {
    const s = evt.startSec.toFixed(3);
    const e = evt.endSec.toFixed(3);
    const amp = (evt.factor - 1).toFixed(3);
    return `if(between(t,${s},${e}),${amp}*sin(PI/2*min(clip((t-${s})/${ramp},0,1),clip((${e}-t)/${ramp},0,1))),0)`;
  });

  const zoomExpr = `1+${envTerms.join('+')}`;

  let cxExpr = String(Math.round(outW / 2));
  let cyExpr = String(Math.round(outH / 2));
  for (let i = zoomEvents.length - 1; i >= 0; i--) {
    const evt = zoomEvents[i];
    const s = evt.startSec.toFixed(3);
    const e = evt.endSec.toFixed(3);
    const fx = Math.round((evt.x / vpW) * outW);
    const fy = Math.round((evt.y / vpH) * outH);
    cxExpr = `if(between(t,${s},${e}),${fx},${cxExpr})`;
    cyExpr = `if(between(t,${s},${e}),${fy},${cyExpr})`;
  }

  return [
    `scale=w='trunc(${outW}*(${zoomExpr})/2)*2':h='trunc(${outH}*(${zoomExpr})/2)*2':eval=frame:flags=lanczos`,
    `crop=${outW}:${outH}:'clip((${cxExpr})*iw/${outW}-${outW}/2,0,iw-${outW})':'clip((${cyExpr})*ih/${outH}-${outH}/2,0,ih-${outH})'`,
  ];
}

export async function processVideo({
  rawVideoPath,
  outputPath,
  format,
  fps,
  width,
  viewport = null,
  trimOffsetSeconds = 0,
  background = null,
  zoomEvents = [],
  frameAssets = null,
}) {
  const ffmpegBin = await resolveFfmpegBinary();
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  const outW = format === 'mp4' || frameAssets ? makeEven(width) : width;
  const outH = frameAssets
    ? frameAssets.videoHeight
    : viewport
      ? makeEven(outW * (viewport.height / viewport.width))
      : null;

  const baseFilters = [`fps=${fps}`];
  if (outH) {
    baseFilters.push(`scale=${outW}:${outH}:flags=lanczos`);
  } else {
    baseFilters.push(`scale=${outW}:-2:flags=lanczos`);
  }

  if (zoomEvents.length > 0 && outH) {
    baseFilters.push(...buildZoomFilters(zoomEvents, outW, outH, viewport));
  }

  const args = ['-y'];
  if (trimOffsetSeconds > 0.05) {
    args.push('-ss', trimOffsetSeconds.toFixed(3));
  }
  args.push('-i', rawVideoPath);

  if (frameAssets) {
    args.push('-framerate', String(fps), '-loop', '1', '-i', frameAssets.backdropPath);
    args.push('-i', frameAssets.maskPath);

    const composePrefix = `[0:v]${baseFilters.join(',')},format=yuva420p[vid];[2:v]format=gray[mask];[vid][mask]alphamerge[rounded];[1:v][rounded]overlay=${frameAssets.videoX}:${frameAssets.videoY}:shortest=1`;

    if (format === 'gif') {
      const fc = `${composePrefix},split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
      args.push('-filter_complex', fc, outputPath);
    } else if (format === 'mp4') {
      const fc = `${composePrefix}[out]`;
      args.push(
        '-filter_complex',
        fc,
        '-map',
        '[out]',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '20',
        '-preset',
        'slow',
        '-movflags',
        '+faststart',
        outputPath
      );
    } else {
      throw new Error(`Unsupported output format: ${format}`);
    }
  } else {
    const padFilter = buildBackgroundFilter(background);
    if (padFilter) {
      baseFilters.push(padFilter);
    }

    if (format === 'gif') {
      const chain = baseFilters.join(',');
      const vf = `${chain},split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
      args.push('-vf', vf, outputPath);
    } else if (format === 'mp4') {
      args.push(
        '-vf',
        baseFilters.join(','),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '20',
        '-preset',
        'slow',
        '-movflags',
        '+faststart',
        outputPath
      );
    } else {
      throw new Error(`Unsupported output format: ${format}`);
    }
  }

  await runFfmpeg(ffmpegBin, args);

  const stats = await fs.stat(outputPath);
  return {
    outputPath,
    sizeBytes: stats.size,
    sizeMB: stats.size / (1024 * 1024),
  };
}
