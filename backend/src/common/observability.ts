import { Controller, Get, Injectable, OnModuleDestroy, OnModuleInit, Req, Res } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { Database } from '../database/database';
import { Config } from './config';
import { equalSecret } from './crypto';
import { forbidden } from './errors';
import { Public } from '../identity/access';

@Injectable()
export class Metrics {
  requests = 0;
  errors = 0;
  durationMs = 0;
  middleware = (_req: Request, res: Response, next: NextFunction) => {
    const started = performance.now();
    res.on('finish', () => {
      this.requests++;
      this.durationMs += performance.now() - started;
      if (res.statusCode >= 500) this.errors++;
    });
    next();
  };
}
@Controller()
export class HealthController {
  constructor(
    private readonly db: Database,
    private readonly config: Config,
    private readonly metrics: Metrics,
  ) {}
  @Public()
  @Get('health')
  async health() {
    await this.db.query('select 1');
    return { status: 'ok', demo: this.config.demo, name: 'S-plit', backend: 'NestJS' };
  }
  @Public()
  @Get('metrics')
  async report(@Req() req: Request, @Res() res: Response) {
    if (
      !this.config.metricsToken ||
      !equalSecret(req.get('Authorization') ?? '', `Bearer ${this.config.metricsToken}`)
    )
      throw forbidden();
    const [queue] = await this.db.query(
      `select count(*) filter(where status in ('PENDING','PROCESSING'))::int as pending,count(*) filter(where status='FAILED')::int as failed from webhook_inbox`,
    );
    res
      .type('text/plain')
      .send(
        [
          `split_http_requests_total ${this.metrics.requests}`,
          `split_http_errors_total ${this.metrics.errors}`,
          `split_http_duration_seconds_sum ${this.metrics.durationMs / 1000}`,
          `split_db_queries_total ${this.db.metrics.queries}`,
          `split_db_query_seconds_sum ${this.db.metrics.queryMs / 1000}`,
          `split_db_pool_connections ${this.db.pool.totalCount}`,
          `split_db_pool_waiting ${this.db.pool.waitingCount}`,
          `split_payment_jobs_pending ${queue.pending}`,
          `split_payment_jobs_failed ${queue.failed}`,
          `split_process_heap_bytes ${process.memoryUsage().heapUsed}`,
        ].join('\n') + '\n',
      );
  }
}
@Injectable()
export class Maintenance implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  constructor(private readonly db: Database) {}
  onModuleInit() {
    this.timer = setInterval(() => {
      void this.cleanup().catch(() => process.stderr.write('Session maintenance failed\n'));
    }, 60000);
    this.timer.unref();
  }
  async cleanup() {
    await this.db.query("delete from request_windows where starts_at<now()-interval '2 minutes'");
    await this.db.query('delete from staff_sessions where expires_at<now()');
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
