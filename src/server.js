import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

function checkUrlReachable(targetUrl) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      resolve(false);
      return;
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      parsed,
      { method: 'GET', timeout: 1500, rejectUnauthorized: false },
      (res) => {
        res.resume();
        resolve(res.statusCode !== undefined && res.statusCode < 500);
      }
    );

    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

function killProcessTree(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.killed) {
      resolve();
      return;
    }

    const done = () => resolve();
    child.once('exit', done);

    try {
      if (process.platform !== 'win32' && child.pid) {
        process.kill(-child.pid, 'SIGTERM');
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      resolve();
      return;
    }

    const timer = setTimeout(() => {
      if (child.exitCode === null) {
        try {
          if (process.platform !== 'win32' && child.pid) {
            process.kill(-child.pid, 'SIGKILL');
          } else {
            child.kill('SIGKILL');
          }
        } catch {
          // ignore
        }
      }
      resolve();
    }, 2000);
    timer.unref();
  });
}

export async function startManagedServer(serverConfig, targetUrl, { onProgress } = {}) {
  const { command, cwd, readyTimeout = 30000, readyUrl } = serverConfig;
  const pollUrl = readyUrl || targetUrl;

  if (onProgress) {
    onProgress(`Starting server: ${command}`);
  }

  const child = spawn(command, {
    cwd,
    shell: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      BROWSER: 'none',
    },
  });

  const logs = [];
  const pushLogs = (chunk) => {
    const lines = chunk.toString().split('\n').filter(Boolean);
    for (const line of lines) {
      logs.push(line);
      if (logs.length > 25) logs.shift();
    }
  };

  child.stdout?.on('data', pushLogs);
  child.stderr?.on('data', pushLogs);

  let exited = false;
  let exitCode = null;
  let spawnError = null;

  child.on('error', (err) => {
    spawnError = err;
    exited = true;
  });
  child.on('exit', (code) => {
    exitCode = code;
    exited = true;
  });

  const startTime = Date.now();
  if (onProgress) {
    onProgress(`Waiting for ${pollUrl}...`);
  }

  while (Date.now() - startTime < readyTimeout) {
    if (spawnError) {
      throw new Error(`Failed to start server "${command}": ${spawnError.message}`);
    }
    if (exited) {
      const tail = logs.length ? `\n${logs.join('\n')}` : '';
      throw new Error(
        `Server "${command}" exited early with code ${exitCode} before ${pollUrl} became ready.${tail}`
      );
    }

    if (await checkUrlReachable(pollUrl)) {
      return {
        url: targetUrl,
        stop: () => killProcessTree(child),
      };
    }

    await new Promise((r) => setTimeout(r, 250));
  }

  await killProcessTree(child);
  const tail = logs.length ? `\nRecent server output:\n${logs.join('\n')}` : '';
  throw new Error(
    `Timed out after ${readyTimeout}ms waiting for ${pollUrl} from "${command}".${tail}`
  );
}

async function resolveStaticFile(rootDir, requestPathname, spa) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPathname);
  } catch {
    return null;
  }

  const cleanPath = decoded.replace(/^\/+/, '');
  const candidate = path.resolve(rootDir, cleanPath);

  if (candidate !== rootDir && !candidate.startsWith(rootDir + path.sep)) {
    return null;
  }

  try {
    const stat = await fs.stat(candidate);
    if (stat.isFile()) {
      return candidate;
    }
    if (stat.isDirectory()) {
      const dirIndex = path.join(candidate, 'index.html');
      const indexStat = await fs.stat(dirIndex);
      if (indexStat.isFile()) {
        return dirIndex;
      }
    }
  } catch {
    // Fall through to SPA fallback check
  }

  if (spa && !path.extname(cleanPath)) {
    const rootIndex = path.join(rootDir, 'index.html');
    try {
      const indexStat = await fs.stat(rootIndex);
      if (indexStat.isFile()) {
        return rootIndex;
      }
    } catch {
      // No root index.html
    }
  }

  return null;
}

export async function startStaticServer(serveConfig, targetPathOrUrl) {
  const { dir, port = 0, spa = true } = serveConfig;

  let dirStat;
  try {
    dirStat = await fs.stat(dir);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`Static serve directory not found: ${dir}`);
    }
    throw err;
  }

  if (!dirStat.isDirectory()) {
    throw new Error(`Static serve path is not a directory: ${dir}`);
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const filePath = await resolveStaticFile(dir, reqUrl.pathname, spa);

    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    try {
      const content = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      });
      res.end(content);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal server error');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  let finalPath = '/';
  if (targetPathOrUrl) {
    if (/^https?:\/\//i.test(targetPathOrUrl)) {
      const parsed = new URL(targetPathOrUrl);
      finalPath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } else {
      finalPath = targetPathOrUrl.startsWith('/') ? targetPathOrUrl : `/${targetPathOrUrl}`;
    }
  }

  return {
    url: `${baseUrl}${finalPath}`,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}
