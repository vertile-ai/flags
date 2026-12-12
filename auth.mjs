import { randomBytes, createHash } from 'node:crypto';

const {
  CONSOLE_ORIGIN: origin, AUTH_ISSUER: issuer, AUTH_CLIENT_ID: client,
  AUTH_CLIENT_SECRET: secret, AUTH_OWNER_SUB: owner,
} = process.env;

export const remote = Boolean(origin);
if (remote && (!owner || !client || !secret || ![origin, issuer].every((s) =>
  s?.startsWith('https://') && new URL(s).origin === s))) {
  throw new Error('Remote console requires HTTPS origins and the full owner configuration');
}

const callback = origin + '/auth/callback';
const random = () => randomBytes(32).toString('base64url');
const hash = (s) => createHash('sha256').update(s).digest('base64url');
const cookie = (name, value, seconds) =>
  '__Host-' + name + '=' + value + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + seconds;
const activeSessions = new Set();
const localSessions = {
  add(id) {
    activeSessions.add(id);
    setTimeout(() => activeSessions.delete(id), 8 * 3600 * 1000).unref();
  },
  has: (id) => activeSessions.has(id),
  delete: (id) => activeSessions.delete(id),
};

async function isOwner(code, verifier) {
  const token = await fetch(issuer + '/api/auth/oauth2/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Basic ' + Buffer.from(client + ':' + secret).toString('base64') },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: callback,
      code_verifier: verifier, resource: origin,
    }),
  });
  if (!token.ok) return false;
  const { access_token } = await token.json();
  if (!access_token) return false;
  const info = await fetch(issuer + '/api/auth/oauth2/userinfo', {
    headers: { Authorization: 'Bearer ' + access_token },
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!info.ok) return false;
  const claims = await info.json();
  return claims.sub === owner && claims.email_verified === true;
}

// Return true only when the request may reach the flag store.
export async function authorize(req, res, url, sessions = localSessions) {
  const local = ['localhost:10311', '127.0.0.1:10311'].includes(req.headers.host);
  const stop = (status, message, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
    res.end(message);
    return false;
  };
  if (!remote && local) return true;
  if (!remote || 'https://' + req.headers.host !== origin) {
    if (local && req.method === 'GET' && url.pathname === '/') return stop(302, '', { Location: origin });
    return stop(403, 'Forbidden');
  }
  const cookies = Object.fromEntries((req.headers.cookie || '').split(/; */).map((s) => s.split('=')));
  const session = cookies['__Host-flags'];
  if (req.method === 'POST' && url.pathname === '/auth/logout' && req.headers.origin === origin) {
    await sessions.delete(session);
    return stop(303, '', { Location: '/', 'Set-Cookie': cookie('flags', '', 0) });
  }
  if (req.method === 'GET' && url.pathname === '/auth/callback') {
    const query = url.searchParams;
    const verifier = cookies['__Host-verifier'];
    res.setHeader('Set-Cookie', cookie('verifier', '', 0));
    if (!verifier || query.get('state') !== hash('state:' + verifier) ||
        query.get('iss') !== issuer || !query.get('code')) return stop(403, 'Invalid sign-in.');
    if (!(await isOwner(query.get('code'), verifier))) return stop(403, 'Access denied.');
    const id = random();
    await sessions.add(id);
    return stop(303, '', { Location: '/', 'Set-Cookie': [cookie('verifier', '', 0), cookie('flags', id, 28800)] });
  }
  if (await sessions.has(session)) return true;
  if (req.method !== 'GET' || url.pathname !== '/') return stop(401, 'Sign in required.');
  const verifier = random();
  const params = new URLSearchParams({
    client_id: client, redirect_uri: callback, response_type: 'code', scope: 'openid email profile',
    state: hash('state:' + verifier), code_challenge: hash(verifier), code_challenge_method: 'S256',
    prompt: 'login',
  });
  return stop(302, '', {
    Location: issuer + '/api/auth/oauth2/authorize?' + params,
    'Set-Cookie': cookie('verifier', verifier, 600),
  });
}
