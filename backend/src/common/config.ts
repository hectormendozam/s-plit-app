import { Injectable } from '@nestjs/common';

function integer(name: string, fallback: number, min: number, max: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Invalid ${name}`);
  return value;
}

@Injectable()
export class Config {
  readonly production = process.env.SPLIT_PRODUCTION === 'true';
  readonly demo = process.env.DEMO_MODE === 'true';
  readonly secureCookie = process.env.COOKIE_SECURE === 'true';
  readonly port = integer('PORT', 8080, 1, 65535);
  readonly host = process.env.HOST ?? '127.0.0.1';
  readonly origin = process.env.PUBLIC_ORIGIN ?? 'http://localhost:4200';
  readonly origins = new Set(
    (
      process.env.ALLOWED_ORIGINS ??
      (this.production
        ? this.origin
        : `${this.origin},http://127.0.0.1:4200,http://localhost:8080,http://127.0.0.1:8080`)
    )
      .split(',')
      .map((s) => s.trim()),
  );
  readonly trustedProxies = (process.env.TRUSTED_PROXIES ?? '').split(',').filter(Boolean);
  readonly poolSize = integer('DB_POOL_SIZE', 10, 1, 100);
  readonly timezone = process.env.RESTAURANT_TIMEZONE ?? 'America/Mexico_City';
  readonly metricsToken = process.env.METRICS_TOKEN ?? '';
  constructor() {
    for (const origin of [this.origin, ...this.origins]) {
      const url = new URL(origin);
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin)
        throw new Error('Origins must contain only scheme and host');
    }
    new Intl.DateTimeFormat('es-MX', { timeZone: this.timezone });
    if (
      this.production &&
      (this.demo ||
        !this.secureCookie ||
        [...this.origins].some((o) => !o.startsWith('https://')) ||
        !process.env.DATABASE_PASSWORD ||
        process.env.DATABASE_PASSWORD.endsWith('local_only'))
    ) {
      throw new Error(
        'Production requires HTTPS, secure cookies, a private database password and demo disabled',
      );
    }
  }
}
