import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';

async function resolveFfmpegBinary() {
  if (ffmpegStatic) {
    try {
      await fs.access(ffmpegStatic);
      return ffmpegStatic;
    } catch {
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

    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        const tail = stderr.trim().split('\n').slice(-8).join('\n');
        reject(new Error(`FFmpeg exited with code ${code}:\n${tail}`));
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

export async function processVideo({
  rawVideoPath,
  outputPath,
  format,
  fps,
  width,
  trimOffsetSeconds = 0,
  background = null,
}) {
  const ffmpegBin = await resolveFfmpegBinary();
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  const args = ['-y'];
  if (trimOffsetSeconds > 0.05) {
    args.push('-ss', trimOffsetSeconds.toFixed(3));
  }
  args.push('-i', rawVideoPath);

  const padFilter = buildBackgroundFilter(background);

  if (format === 'gif') {
    const filters = [`fps=${fps}`, `scale=${width}:-1:flags=lanczos`];
    if (padFilter) {
      filters.push(padFilter);
    }
    const chain = filters.join(',');
    const vf = `${chain},split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;

    args.push('-vf', vf, outputPath);
  } else if (format === 'mp4') {
    // Ensure even dimensions for libx264 + yuv420p
    const evenWidth = width % 2 === 0 ? width : Math.max(2, width - 1);
    const filters = [`fps=${fps}`, `scale=${evenWidth}:-2:flags=lanczos`];
    if (padFilter) {
      filters.push(padFilter);
    }
    args.push(
      '-vf',
      filters.join(','),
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

  await runFfmpeg(ffmpegBin, args);

  const stats = await fs.stat(outputPath);
  return {
    outputPath,
    sizeBytes: stats.size,
    sizeMB: stats.size / (1024 * 1024),
  };
}
