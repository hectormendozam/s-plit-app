import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, PoolClient, PoolConfig, QueryResultRow } from 'pg';
import { Config } from '../common/config';

export function connectionConfig(owner = false): PoolConfig {
  const url = (process.env.DATABASE_URL ?? 'postgresql://127.0.0.1:54329/split').replace(/^jdbc:/, '');
  const parsed = new URL(url);
  const useUrlCredentials = process.env.ALLOW_DATABASE_URL_CREDENTIALS === 'true' && !process.env.DATABASE_USER;
  if ((parsed.username || parsed.password) && !useUrlCredentials && !process.env.DATABASE_PASSWORD && !process.env.MIGRATION_PASSWORD)
    throw new Error('Use DATABASE_USER/PASSWORD instead of credentials inside DATABASE_URL');
  return {
    host: useUrlCredentials ? parsed.hostname : (process.env.DATABASE_HOST ?? parsed.hostname),
    port: Number(useUrlCredentials ? (parsed.port || 5432) : (process.env.DATABASE_PORT ?? (parsed.port || 5432))),
    database: useUrlCredentials ? decodeURIComponent(parsed.pathname.slice(1)) : (process.env.DATABASE_NAME ?? decodeURIComponent(parsed.pathname.slice(1))),
    user: useUrlCredentials ? parsed.username : (owner ? (process.env.MIGRATION_USER ?? parsed.username ?? 'split_owner') : (process.env.DATABASE_USER ?? parsed.username ?? 'split_app')),
    password: owner
      ? (useUrlCredentials ? decodeURIComponent(parsed.password) : (process.env.MIGRATION_PASSWORD ?? decodeURIComponent(parsed.password) ?? 'split_owner_local_only'))
      : (useUrlCredentials ? decodeURIComponent(parsed.password) : (process.env.DATABASE_PASSWORD ?? decodeURIComponent(parsed.password) ?? 'split_local_only')),
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    application_name: owner ? 'split-migration' : 'split-api',
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  };
}

@Injectable()
export class Database implements OnApplicationShutdown, OnModuleInit {
  readonly pool: Pool;
  private readonly context = new AsyncLocalStorage<{ tenant: string; client: PoolClient }>();
  readonly metrics = { queries: 0, queryMs: 0, transactions: 0 };
  constructor(config: Config) {
    this.pool = new Pool({
      ...connectionConfig(),
      max: config.poolSize,
      statement_timeout: 10000,
      idle_in_transaction_session_timeout: 15000,
    });
    this.pool.on('error', () => process.stderr.write('Database idle connection failed\n'));
  }
  async onModuleInit() {
    const [role] = await this.query<{ safe: boolean }>(
      `select not rolsuper and not rolbypassrls as safe from pg_roles where rolname=current_user`,
    );
    if (!role?.safe) throw new Error('The API database role must not bypass RLS');
    const [schema] = await this.query<{ ready: boolean }>(
      `select to_regclass('public.webhook_inbox') is not null as ready`,
    );
    if (!schema.ready) throw new Error('Run npm run db:migrate before starting the API');
  }
  async query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []): Promise<T[]> {
    const started = performance.now();
    try {
      return (await (this.context.getStore()?.client ?? this.pool).query<T>(sql, values)).rows;
    } finally {
      this.metrics.queries++;
      this.metrics.queryMs += performance.now() - started;
    }
  }
  async transaction<T>(tenant: string, work: () => Promise<T>): Promise<T> {
    const current = this.context.getStore();
    if (current) {
      if (current.tenant !== tenant) throw new Error('Cross-tenant nested transaction');
      return work();
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("select set_config('app.tenant_id',$1,true)", [tenant]);
      const result = await this.context.run({ tenant, client }, work);
      await client.query('COMMIT');
      this.metrics.transactions++;
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  inTransaction() {
    return Boolean(this.context.getStore());
  }
  async onApplicationShutdown() {
    await this.pool.end();
  }
}

export function camel<T = Record<string, unknown>>(row: QueryResultRow): T {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [
      k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
      v instanceof Date ? v.toISOString() : v,
    ]),
  ) as T;
}
