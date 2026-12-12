import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const [source] = process.argv.slice(2);
if (!source || !process.env.DATABASE_URL) throw new Error('Pass the existing service directory and set DATABASE_URL');
const sets = [];
for (const product of readdirSync(join(source, 'flags'), { withFileTypes: true })) {
  if (!product.isDirectory()) continue;
  for (const file of readdirSync(join(source, 'flags', product.name))) {
    if (!file.endsWith('.json')) continue;
    const environment = file.slice(0, -5);
    const id = product.name + '/' + environment;
    const token = readFileSync(join(source, '.private', product.name + '-' + environment + '.key'), 'utf8').trim();
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid API key for ' + id);
    const definitions = JSON.parse(readFileSync(join(source, 'flags', product.name, file), 'utf8'));
    const flags = Object.entries(definitions).map(([key, flag]) => {
      if (Object.keys(flag).some((name) => !['variations', 'defaultRule'].includes(name)) ||
          Object.keys(flag.defaultRule).some((name) => name !== 'variation') ||
          Object.keys(flag.variations).length !== 2 || flag.variations.on !== true || flag.variations.off !== false ||
          !['on', 'off'].includes(flag.defaultRule.variation)) {
        throw new Error('Expected a global boolean flag for ' + id + '/' + key);
      }
      return [key, flag.defaultRule.variation === 'on'];
    });
    sets.push({ id, keyHash: createHash('sha256').update(token).digest('hex'), flags });
  }
}
if (!sets.length) throw new Error('No flag sets found');

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query('BEGIN');
  for (const { id, keyHash, flags } of sets) {
    await db.query('INSERT INTO vertile_flags.flag_set (id, key_hash) VALUES ($1, $2)', [id, keyHash]);
    for (const [key, enabled] of flags) {
      await db.query('INSERT INTO vertile_flags.flag (set_id, key, enabled) VALUES ($1, $2, $3)', [id, key, enabled]);
    }
  }
  await db.query('COMMIT');
  console.log('Imported %d flags across %d sets', sets.reduce((n, set) => n + set.flags.length, 0), sets.length);
} catch (error) {
  await db.query('ROLLBACK');
  throw error;
} finally {
  await db.end();
}
