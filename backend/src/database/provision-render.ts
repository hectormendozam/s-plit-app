import { Client } from 'pg';
import { connectionConfig } from './database';

export async function provisionRenderAppRole() {
  const password = process.env.DATABASE_PASSWORD;
  if (!password) throw new Error('DATABASE_PASSWORD is required to provision the Render app role');
  const client = new Client(connectionConfig(true));
  await client.connect();
  try {
    const { rows: [{ value }] } = await client.query<{ value: string }>('select quote_literal($1) as value', [password]);
    const exists = await client.query("select 1 from pg_roles where rolname='split_app'");
    if (exists.rowCount) await client.query(`alter role split_app password ${value}`);
    else await client.query(`create role split_app login nosuperuser nocreatedb nocreaterole nobypassrls password ${value}`);
  } finally {
    await client.end();
  }
}

