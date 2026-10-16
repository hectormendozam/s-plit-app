import { Injectable } from '@nestjs/common';
import { bad, forbidden } from '../common/errors';
import { OrderRepository } from '../orders/orders.repository';
import { Gateway } from './gateway';
import { PaymentConfig } from './payment.config';
import { InboxJob, PaymentRepository } from './payment.repository';

export class PendingPayment extends Error {}
export function cents(value: unknown): number {
  const match = String(value).match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw forbidden();
  const result = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(result)) throw forbidden();
  return result;
}
@Injectable()
export class Settlement {
  constructor(
    private readonly repo: PaymentRepository,
    private readonly config: PaymentConfig,
    private readonly gateway: Gateway,
    private readonly orders: OrderRepository,
  ) {}
  async process(job: InboxJob) {
    const snapshot = await this.repo.db.transaction(job.tenant_id, () => this.repo.attempt(job.attempt_id));
    if (snapshot.provider !== job.provider) throw forbidden();
    const merchant = this.config.merchant(job.provider, job.tenant_id, snapshot.purpose === 'DINER');
    if (snapshot.merchant !== merchant.account) throw forbidden();
    let amount: number, currency: string, transaction: string;
    if (job.provider === 'stripe') {
      const payment = await this.gateway.stripe('/checkout/sessions/' + job.resource_id, merchant);
      if (
        payment.id !== snapshot.provider_id ||
        payment.id !== job.resource_id ||
        payment.client_reference_id !== snapshot.id ||
        payment.metadata?.attempt_id !== snapshot.id ||
        payment.livemode !== this.config.live ||
        !Number.isSafeInteger(payment.amount_total)
      )
        throw forbidden();
      if (payment.payment_status !== 'paid') throw new PendingPayment();
      amount = payment.amount_total;
      currency = String(payment.currency).toUpperCase();
      transaction = payment.payment_intent;
    } else {
      const payment = await this.gateway.mercado('/v1/payments/' + job.resource_id, merchant);
      if (
        String(payment.id) !== job.resource_id ||
        payment.external_reference !== snapshot.id ||
        payment.live_mode !== this.config.live ||
        String(payment.collector_id) !== merchant.account
      )
        throw forbidden();
      if (payment.status !== 'approved') throw new PendingPayment();
      if (cents(payment.transaction_amount_refunded ?? 0) !== 0) throw forbidden();
      amount = cents(payment.transaction_amount);
      currency = payment.currency_id;
      transaction = String(payment.id);
    }
    if (
      typeof transaction !== 'string' ||
      !transaction ||
      transaction.length > 200 ||
      amount !== snapshot.amount ||
      currency !== 'MXN'
    )
      throw forbidden();
    await this.repo.serialized(job.tenant_id, async () => {
      const attempt = await this.repo.attempt(job.attempt_id, true);
      if (attempt.status === 'PAID') {
        if (attempt.transaction_id !== transaction)
          throw bad('Transacción adicional: requiere conciliación.');
        return;
      }
      // Signed Mercado Pago notifications can recover a confirmed payment after a lost checkout response.
      if (attempt.status !== 'OPEN' && !(attempt.status === 'REVIEW' && job.provider === 'mercadopago'))
        throw forbidden();
      if (attempt.amount !== amount || attempt.merchant !== merchant.account) throw forbidden();
      if (attempt.purpose === 'DINER') {
        const [order] = await this.repo.db.query(
          'select status,payment_status from orders where id=$1 for update',
          [attempt.order_id],
        );
        if (!order || order.status !== 'PAYMENT_PENDING' || order.payment_status === 'PAID')
          throw bad('El pedido requiere conciliación.');
        await this.repo.db.query(
          "update orders set payment_status='PAID',status='SENT_TO_BAR',updated_at=now() where id=$1",
          [attempt.order_id],
        );
        await this.orders.event(job.tenant_id, attempt.order_id!, 'PROVIDER_PAYMENT_CONFIRMED');
        await this.orders.event(job.tenant_id, attempt.order_id!, 'SENT_TO_BAR');
      } else {
        await this.repo.db.query('select tenant_id from billing_accounts where tenant_id=$1 for update', [
          job.tenant_id,
        ]);
        await this.repo.db.query(
          "update billing_accounts set activated_at=coalesce(activated_at,now()),paid_until=greatest(coalesce(paid_until,now()),now())+interval '1 month' where tenant_id=$1",
          [job.tenant_id],
        );
      }
      await this.repo.db.query(
        'insert into payment_events(tenant_id,provider,event_id) values($1,$2,$3) on conflict do nothing',
        [job.tenant_id, job.provider, job.event_key],
      );
      await this.repo.db.query(
        "update payment_attempts set status='PAID',transaction_id=$2,paid_at=now(),creation_token=null,creation_until=null where id=$1",
        [attempt.id, transaction],
      );
    });
  }
}
