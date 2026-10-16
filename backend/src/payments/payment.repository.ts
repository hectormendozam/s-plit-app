import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../database/database';
import { missing } from '../common/errors';
import { Provider } from './payment.config';

export interface Attempt {
  id: string;
  tenant_id: string;
  order_id: string | null;
  purpose: 'DINER' | 'SAAS_SETUP' | 'SAAS_RENEWAL';
  amount: number;
  provider: Provider;
  merchant: string;
  status: 'OPEN' | 'PAID' | 'REVIEW';
  provider_id: string | null;
  checkout_url: string | null;
  transaction_id: string | null;
  created_at: Date;
  return_path: string | null;
  creation_token: string | null;
  creation_until: Date | null;
}
export interface InboxJob {
  id: string;
  tenant_id: string;
  attempt_id: string;
  provider: Provider;
  event_key: string;
  resource_id: string;
  attempts: number;
  claim_token: string;
}
@Injectable()
export class PaymentRepository {
  constructor(readonly db: Database) {}
  async attempt(id: string, lock = false): Promise<Attempt> {
    const [row] = await this.db.query<Attempt>(
      'select * from payment_attempts where id=$1' + (lock ? ' for update' : ''),
      [id],
    );
    if (!row) throw missing();
    return row;
  }
  async serialized<T>(tenant: string, work: () => Promise<T>): Promise<T> {
    return this.db.transaction(tenant, async () => {
      // All payment mutations take this lock first, eliminating order/payment lock inversions.
      await this.db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['payment:' + tenant]);
      return work();
    });
  }
  async route(id: string, provider: Provider): Promise<string> {
    const [row] = await this.db.query('select tenant_id from payment_routes where id=$1 and provider=$2', [
      id,
      provider,
    ]);
    if (!row) throw missing();
    return row.tenant_id;
  }
  async enqueue(tenant: string, attempt: string, provider: Provider, event: string, resource: string) {
    await this.db.query(
      `insert into webhook_inbox(id,tenant_id,attempt_id,provider,event_key,resource_id) values($1,$2,$3,$4,$5,$6) on conflict(provider,tenant_id,event_key) do nothing`,
      [randomUUID(), tenant, attempt, provider, event, resource],
    );
  }
  async claim(): Promise<InboxJob | undefined> {
    const [job] = await this.db.query<InboxJob>(
      `with pending as (
      select id from webhook_inbox where (status='PENDING' and available_at<=now()) or (status='PROCESSING' and lease_until<now()) order by available_at for update skip locked limit 1)
      update webhook_inbox w set status='PROCESSING',attempts=attempts+1,lease_until=now()+interval '60 seconds',claim_token=$1
      from pending where w.id=pending.id returning w.*`,
      [randomUUID()],
    );
    return job;
  }
  async finish(job: InboxJob) {
    await this.db.query(
      "update webhook_inbox set status='DONE',completed_at=now(),lease_until=null,last_error=null where id=$1 and claim_token=$2",
      [job.id, job.claim_token],
    );
  }
  async fail(job: InboxJob, code: string) {
    const delay = Math.min(300, 5 * 2 ** Math.min(job.attempts, 10));
    await this.db.query(
      `update webhook_inbox set status=$3,last_error=$4,available_at=now()+($5*interval '1 second'),lease_until=null where id=$1 and claim_token=$2`,
      [job.id, job.claim_token, job.attempts >= 12 ? 'FAILED' : 'PENDING', code, delay],
    );
  }
}
