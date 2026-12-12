import { consoleHandler } from '../console-handler.mjs';
import { createPostgresStore } from '../postgres.mjs';

const { CONSOLE_ORIGIN, DATABASE_URL } = process.env;
let flags;
let consoleRequest;

export default async function dispatch(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };

  if (!CONSOLE_ORIGIN) return send(503, { message: 'Console origin is required' });
  if (req.headers.host !== new URL(CONSOLE_ORIGIN).host) return send(403, { message: 'Forbidden' });
  const url = new URL(req.url, CONSOLE_ORIGIN);
  if (url.pathname === '/api/dispatch') {
    const route = url.searchParams.get('route');
    if (!route?.startsWith('/')) return send(404, { message: 'Not found' });
    url.pathname = route;
  }

  try {
    flags ??= createPostgresStore(DATABASE_URL);
    const match = /^\/ofrep\/v1\/evaluate\/flags\/([a-z0-9][a-z0-9.-]*)$/.exec(url.pathname);
    if (match) {
      if (req.method !== 'POST') return send(404, { message: 'Not Found' });
      const key = match[1];
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? '')?.[1];
      const row = token && await flags.evaluate(token, key);
      if (!row) return send(401, { message: 'code=401, message=invalid key' });
      let context;
      try {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 65536) throw new Error('Evaluation request is too large.');
        }
        if (body && req.headers['content-type']?.split(';', 1)[0] !== 'application/json') {
          throw new Error('Unsupported Media Type');
        }
        context = body && JSON.parse(body)?.context;
      } catch {
        return send(400, { errorCode: 'INVALID_CONTEXT', errorDetails: 'Invalid evaluation request.', key });
      }
      if (!context || typeof context !== 'object' || Array.isArray(context)) {
        return send(400, { errorCode: 'INVALID_CONTEXT', errorDetails: 'GO Feature Flag requires an evaluation context in the request.', key });
      }
      if (row.enabled === null) {
        return send(404, { errorCode: 'FLAG_NOT_FOUND', errorDetails: 'Error while evaluating the flag: ' + key, key });
      }
      return send(200, {
        key, value: row.enabled, reason: 'STATIC', variant: row.enabled ? 'on' : 'off',
        metadata: { gofeatureflag_cacheable: true },
      });
    }
    if (!['/', '/flags', '/auth/callback', '/auth/logout', '/health'].includes(url.pathname)) {
      return send(404, { message: 'Not found' });
    }
    consoleRequest ??= consoleHandler(flags);
    await consoleRequest(req, res, url);
  } catch {
    if (!res.headersSent) return send(503, { errorCode: 'GENERAL', errorDetails: 'Flag evaluation unavailable' });
    res.end();
  }
}
