import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { bad, forbidden, missing } from '../common/errors';
import { PaymentConfig } from './payment.config';
import { PaymentRepository } from './payment.repository';
import { mercadoSignature, stripeSignature } from './signatures';

@Injectable()
export class Webhooks {
  constructor(
    private readonly config: PaymentConfig,
    private readonly repo: PaymentRepository,
  ) {}
  async stripe(body: Buffer, signature: string) {
    if (!this.config.enabled) throw missing();
    let event;
    try {
      event = JSON.parse(body.toString('utf8'));
    } catch {
      throw bad('Notificación inválida.');
    }
    const connected = typeof event.account === 'string' && event.account.length > 0;
    stripeSignature(
      signature,
      body,
      connected ? this.config.stripeConnectWebhook : this.config.stripeWebhook,
    );
    if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type))
      return;
    if (event.livemode !== this.config.live) throw forbidden();
    const session = event.data?.object;
    if (
      !isUUID(session?.client_reference_id ?? '') ||
      !/^cs_[A-Za-z0-9_]{1,195}$/.test(session?.id ?? '') ||
      typeof event.id !== 'string' ||
      !event.id ||
      event.id.length > 200
    )
      throw forbidden();
    const tenant = await this.repo.route(session.client_reference_id, 'stripe');
    await this.repo.db.transaction(tenant, async () => {
      const attempt = await this.repo.attempt(session.client_reference_id);
      const merchant = this.config.merchant('stripe', tenant, attempt.purpose === 'DINER');
      if (connected !== merchant.connected || (connected && event.account !== merchant.account))
        throw forbidden();
      await this.repo.enqueue(tenant, attempt.id, 'stripe', event.id, session.id);
    });
  }
  async mercado(id: string, dataId: string, requestId: string, signature: string) {
    if (!this.config.enabled) throw missing();
    const tenant = await this.repo.route(id, 'mercadopago');
    await this.repo.db.transaction(tenant, async () => {
      const attempt = await this.repo.attempt(id);
      const merchant = this.config.merchant('mercadopago', tenant, attempt.purpose === 'DINER');
      mercadoSignature(signature, requestId, dataId, merchant.secret);
      await this.repo.enqueue(tenant, id, 'mercadopago', `payment:${dataId}:approved`, dataId);
    });
  }
  async attempts(tenant: string) {
    return this.repo.db.transaction(tenant, async () =>
      (
        await this.repo.db.query(
          `select p.id,p.purpose,p.provider,p.amount,p.status,p.created_at,p.paid_at,
      (select count(*)::int from webhook_inbox w where w.attempt_id=p.id and w.tenant_id=$1 and w.status='FAILED') as failed_events
      from payment_attempts p order by p.created_at desc limit 50`,
          [tenant],
        )
      ).map((row) => ({
        id: row.id,
        purpose: row.purpose,
        provider: row.provider,
        amount: row.amount,
        status: row.status,
        createdAt: row.created_at,
        paidAt: row.paid_at,
        failedEvents: row.failed_events,
      })),
    );
  }
  async retry(tenant: string, id: string) {
    return this.repo.serialized(tenant, async () => {
      const attempt = await this.repo.attempt(id);
      if (attempt.status === 'PAID') return { queued: false };
      const pending = await this.repo.db.query(
        "select id from webhook_inbox where tenant_id=$1 and attempt_id=$2 and status in ('PENDING','PROCESSING') limit 1",
        [tenant, id],
      );
      if (pending.length) return { queued: true };
      const retried = await this.repo.db.query(
        "update webhook_inbox set status='PENDING',attempts=0,available_at=now(),last_error=null where tenant_id=$1 and attempt_id=$2 and status='FAILED' returning id",
        [tenant, id],
      );
      if (retried.length) return { queued: true };
      if (attempt.provider === 'stripe' && attempt.provider_id) {
        await this.repo.enqueue(tenant, id, 'stripe', 'reconcile:' + randomUUID(), attempt.provider_id);
        return { queued: true };
      }
      throw bad('No hay una notificación verificable. Revisa el pago en la pasarela; no crees otro cobro.');
    });
  }
}
