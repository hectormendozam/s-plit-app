import { HttpException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Entitlements } from '../billing/entitlements';
import { MONTHLY, SETUP } from '../billing/billing.service';
import { bad, forbidden, missing, unavailable } from '../common/errors';
import { Guests } from '../orders/guests.service';
import { Restaurants } from '../restaurants/restaurants.service';
import { Gateway, safeCheckout } from './gateway';
import { PaymentConfig, Provider } from './payment.config';
import { Attempt, PaymentRepository } from './payment.repository';

@Injectable()
export class Checkout {
  constructor(
    private readonly repo: PaymentRepository,
    private readonly config: PaymentConfig,
    private readonly gateway: Gateway,
    private readonly entitlements: Entitlements,
    private readonly guests: Guests,
    private readonly restaurants: Restaurants,
  ) {}
  async open(tenant: string, provider: Provider, orderId?: string, guestToken?: string) {
    const merchant = this.config.merchant(provider, tenant, Boolean(orderId));
    if (await this.entitlements.isDemo(tenant))
      throw bad('Usa los pagos simulados en los restaurantes de demostración.');
    const draft = await this.repo.serialized(tenant, async () => {
      let amount: number, purpose: Attempt['purpose'], returnPath: string;
      if (orderId) {
        await this.entitlements.requireActive(tenant);
        const guest = await this.guests.identify(guestToken!);
        const [order] = await this.repo.db.query(
          `select o.*,t.qr_token from orders o join dining_tables t on t.id=o.table_id where o.id=$1 and o.guest_id=$2 for update of o`,
          [orderId, guest.id],
        );
        if (!order) throw missing();
        if (order.status !== 'PAYMENT_PENDING') throw bad('El pedido ya no está pendiente de pago.');
        amount = order.total;
        purpose = 'DINER';
        returnPath = `/menu/${(await this.restaurants.restaurant(tenant)).slug}?mesa=${order.qr_token}&pago=regreso`;
      } else {
        const [account] = await this.repo.db.query(
          `select *,paid_until>now()+interval '7 days' as too_early from billing_accounts where tenant_id=$1 for update`,
          [tenant],
        );
        if (!account) throw missing();
        if (account.too_early) throw bad('Podrás renovar durante los últimos siete días de tu periodo.');
        purpose = account.activated_at ? 'SAAS_RENEWAL' : 'SAAS_SETUP';
        amount = purpose === 'SAAS_SETUP' ? SETUP : MONTHLY;
        returnPath = '/cuenta?pago=regreso';
      }
      const [old] = await this.repo.db.query<Attempt>(
        orderId
          ? 'select * from payment_attempts where tenant_id=$1 and order_id=$2'
          : "select * from payment_attempts where tenant_id=$1 and purpose<>'DINER' and status in ('OPEN','REVIEW')",
        orderId ? [tenant, orderId] : [tenant],
      );
      const id = old?.id ?? randomUUID();
      if (old) {
        if (old.provider !== provider)
          throw bad(
            'Ya existe un checkout con otra pasarela. Completa ese intento para evitar un doble cobro.',
          );
        if (old.merchant !== merchant.account || old.status !== 'OPEN')
          throw bad('Este pago requiere revisión antes de reintentarlo.');
        if (old.checkout_url) return { id, url: safeCheckout(old.checkout_url, provider) };
        if (old.creation_until && old.creation_until.getTime() > Date.now())
          throw new HttpException('El checkout se está preparando. Espera unos segundos y reintenta.', 409);
        if (Date.now() - old.created_at.getTime() > 23 * 3600000)
          throw bad('El intento venció. Solicita conciliación antes de abrir otro pago.');
      } else {
        await this.repo.db.query('insert into payment_routes values($1,$2,$3)', [id, tenant, provider]);
        await this.repo.db.query(
          'insert into payment_attempts(id,tenant_id,order_id,purpose,amount,provider,merchant,return_path) values($1,$2,$3,$4,$5,$6,$7,$8)',
          [id, tenant, orderId ?? null, purpose, amount, provider, merchant.account, returnPath],
        );
      }
      const claim = randomUUID();
      await this.repo.db.query(
        `update payment_attempts set creation_token=$2,creation_until=now()+interval '60 seconds',return_path=coalesce(return_path,$3),status=$4 where id=$1`,
        [id, claim, returnPath, provider === 'mercadopago' ? 'REVIEW' : 'OPEN'],
      );
      const attempt = await this.repo.attempt(id);
      return {
        id,
        claim,
        attempt,
        title:
          purpose === 'DINER'
            ? 'Pedido en ' + (await this.restaurants.restaurant(tenant)).name
            : purpose === 'SAAS_SETUP'
              ? 'S-plit · Implementación y primer mes'
              : 'S-plit · Renovación mensual',
      };
    });
    if (draft.url) return { url: draft.url, attemptId: draft.id };
    // The claim has committed. No pool connection or order lock is held during provider I/O.
    try {
      const attempt = draft.attempt!;
      const returnUrl = this.config.config.origin + attempt.return_path;
      let result: Record<string, any>;
      let url: string;
      if (provider === 'stripe') {
        const account = await this.gateway.stripe('/account', merchant);
        if (account.id !== merchant.account || account.charges_enabled !== true) throw unavailable();
        result = await this.gateway.stripe(
          '/checkout/sessions',
          merchant,
          {
            mode: 'payment',
            'payment_method_types[0]': 'card',
            client_reference_id: draft.id,
            'metadata[attempt_id]': draft.id,
            'payment_intent_data[metadata][attempt_id]': draft.id,
            success_url: returnUrl,
            cancel_url: returnUrl,
            'line_items[0][quantity]': '1',
            'line_items[0][price_data][currency]': 'mxn',
            'line_items[0][price_data][unit_amount]': String(attempt.amount),
            'line_items[0][price_data][product_data][name]': draft.title!,
          },
          'split-' + draft.id,
        );
        url = result.url;
        if (!/^cs_[A-Za-z0-9_]+$/.test(result.id ?? '')) throw unavailable();
      } else {
        const account = await this.gateway.mercado('/users/me', merchant);
        if (String(account.id) !== merchant.account || account.site_id !== 'MLM') throw unavailable();
        result = await this.gateway.mercado(
          '/checkout/preferences',
          merchant,
          {
            items: [
              {
                id: draft.id,
                title: draft.title,
                quantity: 1,
                currency_id: 'MXN',
                unit_price: attempt.amount / 100,
              },
            ],
            external_reference: draft.id,
            back_urls: { success: returnUrl, pending: returnUrl, failure: returnUrl },
            auto_return: 'approved',
            binary_mode: true,
            notification_url: `${this.config.config.origin}/api/webhooks/mercadopago?attempt=${draft.id}`,
            payment_methods: { excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }], installments: 1 },
          },
          'split-' + draft.id,
        );
        if (String(result.collector_id) !== merchant.account) throw unavailable();
        url = this.config.live ? result.init_point : result.sandbox_init_point;
      }
      url = safeCheckout(url, provider);
      if (typeof result.id !== 'string' || !result.id || result.id.length > 200) throw unavailable();
      return await this.repo.serialized(tenant, async () => {
        const current = await this.repo.attempt(draft.id, true);
        if (current.checkout_url)
          return { url: safeCheckout(current.checkout_url, provider), attemptId: draft.id };
        if (current.creation_token !== draft.claim)
          throw new HttpException('El intento requiere revisión.', 409);
        await this.repo.db.query(
          "update payment_attempts set provider_id=$2,checkout_url=$3,status='OPEN',creation_token=null,creation_until=null where id=$1",
          [draft.id, result.id, url],
        );
        return { url, attemptId: draft.id };
      });
    } catch (error) {
      // Stripe may be retried with its stable key; Mercado Pago remains REVIEW after an ambiguous POST.
      await this.repo
        .serialized(tenant, () =>
          this.repo.db.query(
            'update payment_attempts set creation_until=null,creation_token=null where id=$1 and creation_token=$2',
            [draft.id, draft.claim],
          ),
        )
        .catch(() => {});
      throw error;
    }
  }
}
