import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PaymentConfig } from './payment.config';
import { PaymentRepository } from './payment.repository';
import { PendingPayment, Settlement } from './settlement.service';

@Injectable()
export class PaymentWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('PaymentWorker');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;
  constructor(
    private readonly config: PaymentConfig,
    private readonly repo: PaymentRepository,
    private readonly settlement: Settlement,
  ) {}
  onModuleInit() {
    if (this.config.enabled && process.env.PAYMENT_WORKER_ENABLED !== 'false') {
      this.timer = setInterval(() => {
        void this.drain().catch(() => this.logger.error('Payment queue unavailable'));
      }, 1000);
      this.timer.unref();
    }
  }
  drain(): Promise<void> {
    return (this.running ??= this.batch().finally(() => {
      this.running = undefined;
    }));
  }
  private async batch() {
    for (let index = 0; index < 20 && !this.stopped; index++) {
      const job = await this.repo.claim();
      if (!job) return;
      try {
        await this.settlement.process(job);
        await this.repo.finish(job);
      } catch (error) {
        const code =
          error instanceof PendingPayment
            ? 'PROVIDER_PENDING'
            : error instanceof HttpException && error.getStatus() < 500
              ? 'VERIFICATION_FAILED'
              : 'PROVIDER_UNAVAILABLE';
        await this.repo.fail(job, code);
        if (job.attempts >= 12) this.logger.error(`Payment event needs review id=${job.id} reason=${code}`);
      }
    }
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }
}
