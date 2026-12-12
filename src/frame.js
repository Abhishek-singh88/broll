import fs from 'node:fs/promises';
import path from 'node:path';

export const FRAME_THEMES = {
  aurora: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 45%, #312e81 75%, #0f172a 100%)',
  midnight: 'linear-gradient(135deg, #090d16 0%, #111827 55%, #1e293b 100%)',
  sunset: 'linear-gradient(135deg, #3b0764 0%, #be185d 48%, #f97316 100%)',
  emerald: 'linear-gradient(135deg, #022c22 0%, #065f46 50%, #0f766e 100%)',
  slate: 'linear-gradient(135deg, #1e293b 0%, #334155 50%, #475569 100%)',
  light: 'linear-gradient(135deg, #e0e7ff 0%, #f1f5f9 50%, #fce7f3 100%)',
};

export function resolveBackdropCss(frameConfig, fallbackBackground) {
  if (frameConfig?.background) {
    return FRAME_THEMES[frameConfig.background] || frameConfig.background;
  }
  if (fallbackBackground && typeof fallbackBackground === 'string') {
    return FRAME_THEMES[fallbackBackground] || fallbackBackground;
  }
  return FRAME_THEMES[frameConfig?.theme || 'aurora'] || FRAME_THEMES.aurora;
}

function makeEven(n) {
  const rounded = Math.round(n);
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

export function getFrameLayout(videoWidth, videoHeight, frameConfig) {
  const padding = makeEven(frameConfig.padding ?? 48);
  const titlebarHeight = frameConfig.titlebar === false ? 0 : 38;
  const radius = frameConfig.radius ?? 12;
  const canvasWidth = makeEven(videoWidth + padding * 2);
  const canvasHeight = makeEven(videoHeight + padding * 2 + titlebarHeight);

  return {
    videoWidth,
    videoHeight,
    padding,
    titlebarHeight,
    radius,
    canvasWidth,
    canvasHeight,
    videoX: padding,
    videoY: padding + titlebarHeight,
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function renderFrameAssets({
  browser,
  tempDir,
  videoWidth,
  videoHeight,
  frameConfig,
  background,
  url,
}) {
  const layout = getFrameLayout(videoWidth, videoHeight, frameConfig);
  const backdropCss = resolveBackdropCss(frameConfig, background);
  const isLightTheme = frameConfig.theme === 'light';
  const showTitlebar = layout.titlebarHeight > 0;
  const showUrl = Boolean(frameConfig.urlBar && url);
  const shadowCss =
    frameConfig.shadow === false
      ? 'none'
      : '0 28px 65px rgba(0, 0, 0, 0.55), 0 8px 22px rgba(0, 0, 0, 0.35)';

  const backdropPath = path.join(tempDir, 'broll-backdrop.png');
  const maskPath = path.join(tempDir, 'broll-mask.png');

  const helperContext = await browser.newContext({
    viewport: { width: layout.canvasWidth, height: layout.canvasHeight },
    deviceScaleFactor: 1,
  });

  try {
    const helperPage = await helperContext.newPage();

    const titlebarHtml = showTitlebar
      ? `
        <div class="titlebar">
          <div class="dots">
            <span class="dot red"></span>
            <span class="dot yellow"></span>
            <span class="dot green"></span>
          </div>
          ${showUrl ? `<div class="url-pill">${escapeHtml(url.replace(/^https?:\/\//, ''))}</div>` : ''}
        </div>
      `
      : '';

    const chromeBg = isLightTheme ? '#f8fafc' : '#181f2e';
    const chromeBorder = isLightTheme ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.12)';
    const titlebarBorder = isLightTheme ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)';
    const pillBg = isLightTheme ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.07)';
    const pillColor = isLightTheme ? '#475569' : '#94a3b8';

    await helperPage.setContent(`
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            html, body {
              width: ${layout.canvasWidth}px;
              height: ${layout.canvasHeight}px;
              overflow: hidden;
              background: ${backdropCss};
              font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            }
            .stage {
              width: 100%;
              height: 100%;
              position: relative;
            }
            .window {
              position: absolute;
              left: ${layout.padding}px;
              top: ${layout.padding}px;
              width: ${layout.videoWidth}px;
              height: ${layout.videoHeight + layout.titlebarHeight}px;
              border-radius: ${layout.radius}px;
              background: ${chromeBg};
              box-shadow: ${shadowCss};
              border: 1px solid ${chromeBorder};
              overflow: hidden;
            }
            .titlebar {
              height: ${layout.titlebarHeight}px;
              display: flex;
              align-items: center;
              padding: 0 14px;
              border-bottom: 1px solid ${titlebarBorder};
              position: relative;
            }
            .dots {
              display: flex;
              gap: 8px;
              align-items: center;
            }
            .dot {
              width: 12px;
              height: 12px;
              border-radius: 999px;
              display: inline-block;
            }
            .red { background: #ff5f56; }
            .yellow { background: #ffbd2e; }
            .green { background: #27c93f; }
            .url-pill {
              position: absolute;
              left: 50%;
              transform: translateX(-50%);
              font-size: 12px;
              color: ${pillColor};
              background: ${pillBg};
              padding: 4px 16px;
              border-radius: 6px;
              max-width: 48%;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
            }
          </style>
        </head>
        <body>
          <div class="stage">
            <div class="window">
              ${titlebarHtml}
            </div>
          </div>
        </body>
      </html>
    `);

    await helperPage.screenshot({ path: backdropPath });

    // Render crisp rounded-corner mask matching the exact inner video cutout
    await helperPage.setViewportSize({ width: layout.videoWidth, height: layout.videoHeight });
    const topRadius = showTitlebar ? 0 : layout.radius;
    const bottomRadius = layout.radius;

    await helperPage.setContent(`
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            * { margin: 0; padding: 0; }
            html, body {
              width: ${layout.videoWidth}px;
              height: ${layout.videoHeight}px;
              background: #000000;
              overflow: hidden;
            }
            .cutout {
              width: 100%;
              height: 100%;
              background: #ffffff;
              border-radius: ${topRadius}px ${topRadius}px ${bottomRadius}px ${bottomRadius}px;
            }
          </style>
        </head>
        <body><div class="cutout"></div></body>
      </html>
    `);

    await helperPage.screenshot({ path: maskPath });

    await fs.access(backdropPath);
    await fs.access(maskPath);

    return {
      ...layout,
      backdropPath,
      maskPath,
    };
  } finally {
    await helperContext.close().catch(() => {});
  }
}
