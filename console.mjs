import { authorize, remote } from './auth.mjs';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const paths = new Map();
for (const product of readdirSync('flags', { withFileTypes: true }).filter((d) => d.isDirectory())) {
  for (const file of readdirSync('flags/' + product.name).filter((f) => f.endsWith('.json'))) {
    const id = product.name + '/' + file.slice(0, -5);
    paths.set(id, 'flags/' + id + '.json');
  }
}
createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  const host = req.headers.host;
  if (req.method === 'GET' && req.url === '/health') return send(200, 'OK');
  try {
    if (!(await authorize(req, res))) return;
  } catch {
    return send(502, 'Sign-in unavailable');
  }
  try {
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      });
      return res.end(readFileSync('index.html', 'utf8').replace('<!-- account -->', remote
        ? '<form method="post" action="/auth/logout"><button>Sign out</button></form>'
        : '<span>Local console</span>'));
    }
    if (req.method === 'GET' && req.url === '/flags') {
      return send(
        200,
        [...paths].flatMap(([id, path]) =>
          Object.entries(read(path)).map(([key, f]) => ({
            id,
            key,
            enabled: f.variations[f.defaultRule.variation],
          })),
        ),
      );
    }
    if (req.method !== 'PUT' || req.url !== '/flags') return send(404, 'Not found');
    if (req.headers.origin !== (remote ? process.env.CONSOLE_ORIGIN : 'http://' + host) || req.headers['content-type'] !== 'application/json')
      return send(403, 'Invalid origin');
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2048) req.destroy();
    });
    req.on('end', () => {
      try {
        const { id, key, enabled } = JSON.parse(body);
        const path = paths.get(id);
        if (!path || typeof enabled !== 'boolean') return send(400, 'Invalid change');
        const flags = read(path);
        if (!Object.hasOwn(flags, key)) return send(404, 'Unknown flag');
        const flag = flags[key];
        if (flag.variations.on !== true || flag.variations.off !== false)
          return send(400, 'Unsupported variations');
        flag.defaultRule.variation = enabled ? 'on' : 'off';
        writeFileSync(path + '.tmp', JSON.stringify(flags, null, 2) + '\n');
        renameSync(path + '.tmp', path);
        send(200, { enabled });
      } catch {
        send(400, 'Could not save this change');
      }
    });
  } catch {
    send(500, 'Could not read flag definitions');
  }
}).listen(10311, '0.0.0.0');
