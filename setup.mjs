import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { environments } from './environments.mjs';

mkdirSync('.private', { recursive: true, mode: 0o700 });
const names = Object.keys(environments);
if (!existsSync('flags')) {
  mkdirSync('flags/template', { recursive: true });
  for (const env of names) copyFileSync('examples/flags.json', 'flags/template/' + env + '.json');
}
const flagSets = [];
for (const product of readdirSync('flags', { withFileTypes: true }).filter((d) => d.isDirectory())) {
  for (const env of names) {
    const name = product.name + '-' + env;
    const path = '/flags/' + product.name + '/' + env + '.json';
    JSON.parse(readFileSync('.' + path, 'utf8'));
    const secret = '.private/' + name + '.key';
    if (!existsSync(secret)) writeFileSync(secret, randomBytes(32).toString('hex'), { mode: 0o600 });
    flagSets.push({
      name,
      apiKeys: [readFileSync(secret, 'utf8')],
      pollingInterval: 1000,
      fileFormat: 'json',
      retrievers: [{ kind: 'file', path }],
    });
  }
}
writeFileSync('.private/goff-proxy.yaml', JSON.stringify({ flagSets, logLevel: 'error' }, null, 2), {
  mode: 0o600,
});
