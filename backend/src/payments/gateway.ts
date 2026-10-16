import { Injectable } from '@nestjs/common';
import { Database } from '../database/database';
import { unavailable } from '../common/errors';
import { Merchant, Provider } from './payment.config';

export type ProviderObject = Record<string, any>;
export function safeCheckout(value: string, provider: Provider): string {
  try {
    const url = new URL(value);
    const hosts =
      provider === 'stripe'
        ? ['checkout.stripe.com']
        : [
            'www.mercadopago.com.mx',
            'www.mercadopago.com',
            'sandbox.mercadopago.com.mx',
            'sandbox.mercadopago.com',
          ];
    if (
      url.protocol !== 'https:' ||
      !hosts.includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    )
      throw new Error();
    return url.toString();
  } catch {
    throw unavailable();
  }
}

@Injectable()
export class Gateway {
  constructor(private readonly db: Database) {}
  async stripe(
    path: string,
    merchant: Merchant,
    form?: Record<string, string>,
    key?: string,
  ): Promise<ProviderObject> {
    if (!/^\/(account|checkout\/sessions(?:\/cs_[A-Za-z0-9_]+)?)$/.test(path)) throw unavailable();
    return this.send('https://api.stripe.com/v1' + path, {
      method: form ? 'POST' : 'GET',
      body: form ? new URLSearchParams(form).toString() : undefined,
      headers: {
        Authorization: `Bearer ${merchant.token}`,
        'Stripe-Version': '2025-06-30.basil',
        ...(merchant.connected ? { 'Stripe-Account': merchant.account } : {}),
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': key! } : {}),
      },
    });
  }
  async mercado(
    path: string,
    merchant: Merchant,
    body?: ProviderObject,
    key?: string,
  ): Promise<ProviderObject> {
    if (!/^\/(users\/me|checkout\/preferences|v1\/payments\/\d+)$/.test(path)) throw unavailable();
    return this.send('https://api.mercadopago.com' + path, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: {
        Authorization: `Bearer ${merchant.token}`,
        ...(body ? { 'Content-Type': 'application/json', 'X-Idempotency-Key': key! } : {}),
      },
    });
  }
  private async send(url: string, options: RequestInit): Promise<ProviderObject> {
    if (this.db.inTransaction())
      throw new Error('Provider network calls cannot run inside a database transaction');
    try {
      const response = await fetch(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw unavailable();
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.length;
          if (bytes > 1048576) {
            await reader.cancel();
            throw unavailable();
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw unavailable();
      return result;
    } catch {
      throw unavailable();
    }
  }
}
