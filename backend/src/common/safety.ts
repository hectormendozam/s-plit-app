import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { Config } from './config';
import { Database } from '../database/database';
import { hash } from './crypto';

@Injectable()
export class Safety implements NestMiddleware {
  constructor(
    private readonly config: Config,
    private readonly db: Database,
  ) {}
  async use(req: Request, res: Response, next: NextFunction) {
    res.setHeader('Cache-Control', 'no-store');
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const path = req.path;
    const webhook =
      req.method === 'POST' && ['/api/webhooks/stripe', '/api/webhooks/mercadopago'].includes(path);
    if (write && !webhook && !this.config.origins.has(req.get('Origin') ?? '')) {
      res.status(403).json({ message: 'Origen de solicitud no permitido.' });
      return;
    }
    if (write && Number(req.get('Content-Length') ?? 0) > 65536) {
      res.status(413).json({ message: 'La solicitud es demasiado grande.' });
      return;
    }
    if (write && !req.is('application/json')) {
      res.status(415).json({ message: 'Envía los datos como JSON.' });
      return;
    }
    const bucket = path.startsWith('/api/auth/')
      ? path.slice(10)
      : webhook
        ? 'webhook'
        : path.endsWith('/checkout')
          ? 'checkout'
          : write
            ? 'write'
            : 'read';
    const limit =
      (
        {
          login: 20,
          demo: 20,
          register: 10,
          logout: 30,
          checkout: 30,
          webhook: 1200,
          write: 600,
          read: 6000,
        } as Record<string, number>
      )[bucket] ?? 20;
    try {
      // Express trusts forwarded IPs only from the explicit proxy CIDRs configured at bootstrap.
      const [window] = await this.db.query<{ count: number }>(
        `insert into request_windows(key,starts_at,count) values($1,date_trunc('minute',now()),1)
        on conflict(key) do update set starts_at=date_trunc('minute',now()),count=case when request_windows.starts_at=date_trunc('minute',now()) then request_windows.count+1 else 1 end returning count`,
        [hash(`${req.ip}:${bucket}`)],
      );
      if (window.count > limit) {
        res.setHeader('Retry-After', '60');
        res.status(429).json({ message: 'Demasiados intentos. Espera un minuto y vuelve a intentar.' });
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  }
}
