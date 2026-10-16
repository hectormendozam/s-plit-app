import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { json, Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { Config } from './common/config';
import { Safety } from './common/safety';
import { Metrics } from './common/observability';
import { ApiErrorFilter } from './common/errors';

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const config = app.get(Config);
  app.set('trust proxy', config.trustedProxies.length ? config.trustedProxies : false);
  app.disable('x-powered-by');
  app.use(
    helmet({
      strictTransportSecurity: config.production ? { maxAge: 31536000 } : false,
      referrerPolicy: { policy: 'no-referrer' },
      frameguard: { action: 'deny' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use(app.get(Metrics).middleware);
  const safety = app.get(Safety);
  app.use((req: Request, res: Response, next: NextFunction) => {
    void safety.use(req, res, next);
  });
  app.use(cookieParser());
  app.use(
    json({
      limit: '64kb',
      inflate: false,
      verify: (req, _res, body) => {
        (req as Request & { rawBody: Buffer }).rawBody = Buffer.from(body);
      },
    }),
  );
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      transformOptions: { enableImplicitConversion: false },
      exceptionFactory: () =>
        new BadRequestException('Revisa los campos. Hay datos incompletos o inválidos.'),
    }),
  );
  app.useGlobalFilters(new ApiErrorFilter());
  app.enableShutdownHooks();
  return app;
}
