import { consoleHandler } from './console-handler.mjs';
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
const flags = {
  list() {
    return [...paths].flatMap(([id, path]) =>
      Object.entries(read(path)).map(([key, flag]) => ({
        id, key, enabled: flag.variations[flag.defaultRule.variation],
      })),
    );
  },
  update(id, key, enabled) {
    const path = paths.get(id);
    if (!path) return false;
    const flags = read(path);
    if (!Object.hasOwn(flags, key)) return false;
    const flag = flags[key];
    if (flag.variations.on !== true || flag.variations.off !== false) throw new Error('Unsupported variations');
    flag.defaultRule.variation = enabled ? 'on' : 'off';
    writeFileSync(path + '.tmp', JSON.stringify(flags, null, 2) + '\n');
    renameSync(path + '.tmp', path);
    return true;
  },
};
const handle = consoleHandler(flags);
createServer((req, res) => handle(req, res, new URL(req.url, 'http://localhost'))).listen(10311, '0.0.0.0');
