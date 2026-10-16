import { Client } from 'pg';
import { connectionConfig } from './database';

export async function setup() {
  if (process.env.SPLIT_PRODUCTION === 'true')
    throw new Error('Provision production roles through your database administrator');
  const config = connectionConfig(true);
  if (!['127.0.0.1', 'localhost', 'db'].includes(config.host!))
    throw new Error('db:setup is restricted to the local database');
  const client = new Client({ ...config, database: 'postgres' });
  await client.connect();
  try {
    if (!(await client.query("select 1 from pg_roles where rolname='split_app'")).rows.length) {
      const {
        rows: [quoted],
      } = await client.query('select quote_literal($1) as password', [
        process.env.DATABASE_PASSWORD ?? 'split_local_only',
      ]);
      await client.query(
        `create role split_app login nosuperuser nocreatedb nocreaterole nobypassrls password ${quoted.password}`,
      );
    }
    if (!(await client.query("select 1 from pg_database where datname='split'")).rows.length)
      await client.query('create database split owner split_owner');
    console.log('Local database and restricted application role ready. Existing passwords/data preserved.');
  } finally {
    await client.end();
  }
}
if (require.main === module)
  setup().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
