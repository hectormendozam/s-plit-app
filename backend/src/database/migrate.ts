import { Client } from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { hash } from '../common/crypto';
import { connectionConfig } from './database';

// Flyway CRC32 ignores line endings. Used only to validate the immutable V1/V2 baseline.
function flywayChecksum(sql: string): number {
  let crc = -1;
  for (const byte of Buffer.from(
    sql
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .join(''),
  )) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) | 0;
}

export async function migrate() {
  const client = new Client(connectionConfig(true));
  await client.connect();
  try {
    await client.query('select pg_advisory_lock(83641001)');
    await client.query(
      `create table if not exists split_schema_migrations(version integer primary key, name text not null, checksum text not null, applied_at timestamptz not null default now())`,
    );
    const {
      rows: [legacy],
    } = await client.query(`select to_regclass('public.flyway_schema_history') is not null as exists`);
    const directory = resolve(__dirname, '../../migrations');
    const files = (await readdir(directory))
      .filter((n) => /^V\d+__.+\.sql$/.test(n))
      .sort((a, b) => Number(a.match(/^V(\d+)/)![1]) - Number(b.match(/^V(\d+)/)![1]));
    for (const name of files) {
      const version = Number(name.match(/^V(\d+)/)![1]);
      const sql = await readFile(resolve(directory, name), 'utf8');
      const checksum = hash(sql.replace(/\r\n/g, '\n'));
      const {
        rows: [applied],
      } = await client.query('select checksum from split_schema_migrations where version=$1', [version]);
      if (applied) {
        if (applied.checksum !== checksum) throw new Error(`Migration ${version} changed after application`);
        continue;
      }
      const historical = legacy.exists
        ? (
            await client.query('select checksum, success from flyway_schema_history where version=$1', [
              String(version),
            ])
          ).rows[0]
        : undefined;
      if (historical && (!historical.success || historical.checksum !== flywayChecksum(sql)))
        throw new Error(`Flyway baseline ${version} does not match; restore the original migration`);
      await client.query('BEGIN');
      try {
        if (!historical) await client.query(sql);
        await client.query('insert into split_schema_migrations(version,name,checksum) values($1,$2,$3)', [
          version,
          name,
          checksum,
        ]);
        await client.query('COMMIT');
        console.log(`${historical ? 'Adopted' : 'Applied'} ${name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.query('select pg_advisory_unlock(83641001)').catch(() => {});
    await client.end();
  }
}
if (require.main === module)
  migrate().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
