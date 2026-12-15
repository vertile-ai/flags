import { createHash } from 'node:crypto';
import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';
import { environments } from './environments.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const names = Object.keys(environments);

export function createPostgresStore(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const pool = new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 3000 });
  if (process.env.VERCEL) attachDatabasePool(pool);

  return {
    async list() {
      const { rows } = await pool.query(
        `SELECT set_id AS id, key, enabled FROM vertile_flags.flag
         WHERE split_part(set_id, '/', 2) = ANY($1) ORDER BY set_id, key`,
        [names],
      );
      return rows;
    },
    async update(id, key, enabled) {
      if (!names.includes(id.split('/')[1])) return false;
      const result = await pool.query(
        'UPDATE vertile_flags.flag SET enabled = $3 WHERE set_id = $1 AND key = $2',
        [id, key, enabled],
      );
      return result.rowCount === 1;
    },
    async evaluate(token, key) {
      const { rows: [row] } = await pool.query(
        `SELECT f.enabled FROM vertile_flags.flag_set s
         LEFT JOIN vertile_flags.flag f ON f.set_id = s.id AND f.key = $2
         WHERE s.key_hash = $1 AND split_part(s.id, '/', 2) = ANY($3)`,
        [digest(token), key, names],
      );
      return row;
    },
    sessions: {
      async add(token) {
        await pool.query(
          `WITH expired AS (DELETE FROM vertile_flags.console_session WHERE expires_at <= now())
           INSERT INTO vertile_flags.console_session (token_hash, expires_at)
           VALUES ($1, now() + interval '8 hours')`,
          [digest(token)],
        );
      },
      async has(token) {
        if (!token) return false;
        const result = await pool.query(
          'SELECT 1 FROM vertile_flags.console_session WHERE token_hash = $1 AND expires_at > now()',
          [digest(token)],
        );
        return result.rowCount === 1;
      },
      async delete(token) {
        if (token) await pool.query('DELETE FROM vertile_flags.console_session WHERE token_hash = $1', [digest(token)]);
      },
    },
  };
}
