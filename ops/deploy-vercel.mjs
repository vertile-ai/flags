import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const { GITHUB_SHA, VERCEL_TOKEN, VERCEL_ORG_ID, VERCEL_PROJECT_ID } = process.env;
if (!GITHUB_SHA || !VERCEL_TOKEN || !VERCEL_ORG_ID || !VERCEL_PROJECT_ID) {
  throw new Error('The commit and Vercel deployment settings are required.');
}

const name = 'vertile-flags';
const pathnames = execFileSync('git', [
  'ls-files', '-z', '--', 'api', 'public', 'auth.mjs', 'console-handler.mjs', 'environments.mjs',
  'index.html', 'package.json', 'pnpm-lock.yaml', 'postgres.mjs', 'vercel.json',
], { encoding: 'utf8' }).split('\0').filter(Boolean);

async function vercel(path, body) {
  const response = await fetch(`https://api.vercel.com${path}?teamId=${VERCEL_ORG_ID}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${VERCEL_TOKEN}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(`Vercel API returned ${response.status}: ${result.error?.message ?? response.statusText}`);
  }
  return result;
}

const created = await vercel('/v13/deployments', {
  name,
  project: VERCEL_PROJECT_ID,
  target: 'production',
  files: pathnames.map(file => ({ file, encoding: 'base64', data: readFileSync(file).toString('base64') })),
  meta: { flagsCiSha: GITHUB_SHA },
});
console.log(`Building production deployment ${created.id} for ${GITHUB_SHA}.`);

for (let attempt = 0; attempt < 120; attempt++) {
  const deployment = await vercel(`/v13/deployments/${created.id}`);
  if (deployment.readyState === 'ERROR' || deployment.readyState === 'CANCELED' || deployment.aliasError) {
    throw new Error(`Deployment ${created.id} failed: ${deployment.errorMessage ?? deployment.aliasError?.message ?? deployment.readyState}`);
  }
  if (deployment.readyState === 'READY' && deployment.aliasAssigned) {
    const production = await vercel('/v13/deployments/flags.vertile.ai');
    if (production.id === created.id && production.target === 'production' && production.meta?.flagsCiSha === GITHUB_SHA) {
      console.log(`https://flags.vertile.ai/ is serving ${GITHUB_SHA} from deployment ${created.id}.`);
      process.exit(0);
    }
  }
  await delay(5_000);
}
throw new Error(`Timed out waiting for deployment ${created.id} to serve flags.vertile.ai.`);
