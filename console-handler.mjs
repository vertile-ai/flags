import { readFileSync } from 'node:fs';
import { authorize, remote } from './auth.mjs';
import { environments } from './environments.mjs';

export function consoleHandler(flags) {
  const tabs = Object.entries(environments).map(([name, label]) =>
    `<button value="${name}">${label}</button>`,
  ).join('');
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8').replace('<!-- environments -->', tabs).replace(
    '<!-- account -->',
    remote ? '<form method="post" action="/auth/logout"><button>Sign out</button></form>'
      : '<span>Local console</span>',
  );

  return async (req, res, url) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const { pathname } = url;
    const { host, origin } = req.headers;
    if (req.method === 'GET' && pathname === '/health') return send(200, 'OK');

    try {
      if (!(await authorize(req, res, url, flags.sessions))) return;
    } catch {
      return send(502, 'Sign-in unavailable');
    }

    try {
      if (req.method === 'GET' && pathname === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy':
            "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        });
        return res.end(html);
      }
      if (req.method === 'GET' && pathname === '/flags') return send(200, await flags.list());
      if (req.method !== 'PUT' || pathname !== '/flags') return send(404, 'Not found');

      if (origin !== (remote ? process.env.CONSOLE_ORIGIN : 'http://' + host) ||
          req.headers['content-type'] !== 'application/json') return send(403, 'Invalid origin');
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 2048) {
          send(413, 'Request too large');
          return;
        }
      }
      let change;
      try {
        change = JSON.parse(body);
      } catch {
        return send(400, 'Invalid change');
      }
      if (!change || typeof change.id !== 'string' || typeof change.key !== 'string' ||
          typeof change.enabled !== 'boolean') return send(400, 'Invalid change');
      const { id, key, enabled } = change;
      if (!(await flags.update(id, key, enabled))) return send(404, 'Unknown flag');
      return send(200, { enabled });
    } catch {
      return send(500, 'Could not read or save flag definitions');
    }
  };
}
