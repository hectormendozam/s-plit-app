import { Injectable } from '@nestjs/common';
import { Config } from '../common/config';
import { bad, unavailable } from '../common/errors';

export type Provider = 'stripe' | 'mercadopago';
export interface Merchant {
  account: string;
  token: string;
  secret: string;
  connected: boolean;
}
interface RestaurantAccount {
  stripeAccount?: string;
  mercadoPagoToken?: string;
  mercadoPagoUser?: string;
  mercadoPagoWebhookSecret?: string;
}
@Injectable()
export class PaymentConfig {
  readonly enabled = process.env.PAYMENTS_ENABLED === 'true';
  readonly live = process.env.PAYMENTS_LIVE === 'true';
  readonly stripeKey = process.env.STRIPE_SECRET_KEY ?? '';
  readonly stripeAccount = process.env.STRIPE_ACCOUNT_ID ?? '';
  readonly stripeWebhook = process.env.STRIPE_WEBHOOK_SECRET ?? '';
  readonly stripeConnectWebhook = process.env.STRIPE_CONNECT_WEBHOOK_SECRET ?? '';
  readonly mpToken = process.env.MP_ACCESS_TOKEN ?? '';
  readonly mpUser = process.env.MP_USER_ID ?? '';
  readonly mpWebhook = process.env.MP_WEBHOOK_SECRET ?? '';
  readonly restaurants: Record<string, RestaurantAccount>;
  constructor(readonly config: Config) {
    try {
      this.restaurants = JSON.parse(process.env.RESTAURANT_PAYMENT_ACCOUNTS ?? '{}');
      if (!this.restaurants || Array.isArray(this.restaurants) || typeof this.restaurants !== 'object')
        throw new Error();
    } catch {
      throw new Error('RESTAURANT_PAYMENT_ACCOUNTS must be a server-side JSON object');
    }
    if (this.enabled && (!config.origin.startsWith('https://') || !config.secureCookie || config.demo))
      throw new Error('Payments require HTTPS, COOKIE_SECURE=true and DEMO_MODE=false');
    if (this.live && process.env.COMMERCE_LAUNCH_APPROVED !== 'true')
      throw new Error('Complete commercial activation before enabling live charges');
    if (this.enabled && this.stripeKey && !this.stripeKey.startsWith(this.live ? 'sk_live_' : 'sk_test_'))
      throw new Error('Stripe key and payment mode do not match');
  }
  merchant(provider: Provider, tenant: string, diner: boolean): Merchant {
    if (!this.enabled) throw unavailable();
    const restaurant = this.restaurants[tenant] ?? {};
    if (provider === 'stripe') {
      const account = diner ? (restaurant.stripeAccount ?? '') : this.stripeAccount;
      const secret = diner ? this.stripeConnectWebhook : this.stripeWebhook;
      if (
        !this.stripeKey ||
        !/^acct_[A-Za-z0-9]+$/.test(account) ||
        !secret ||
        (diner && account === this.stripeAccount)
      )
        throw unavailable();
      return { account, token: this.stripeKey, secret, connected: diner };
    }
    if (provider === 'mercadopago') {
      const account = diner ? (restaurant.mercadoPagoUser ?? '') : this.mpUser;
      const token = diner ? (restaurant.mercadoPagoToken ?? '') : this.mpToken;
      const secret = diner ? (restaurant.mercadoPagoWebhookSecret ?? '') : this.mpWebhook;
      if (!/^\d+$/.test(account) || !token || !secret || (diner && account === this.mpUser))
        throw unavailable();
      return { account, token, secret, connected: false };
    }
    throw bad('Pasarela no admitida.');
  }
  available(tenant: string, diner: boolean): Provider[] {
    return (['stripe', 'mercadopago'] as Provider[]).filter((provider) => {
      try {
        this.merchant(provider, tenant, diner);
        return true;
      } catch {
        return false;
      }
    });
  }
}
