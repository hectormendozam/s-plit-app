import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Config } from './common/config';
import { Database } from './database/database';
import { Entitlements } from './billing/entitlements';
import { Billing } from './billing/billing.service';
import { Identity } from './identity/identity.service';
import { IdentityController } from './identity/identity.controller';
import { AccessGuard } from './identity/access';
import { Restaurants } from './restaurants/restaurants.service';
import { RestaurantsController } from './restaurants/restaurants.controller';
import { Translations } from './restaurants/translations.service';
import { Guests } from './orders/guests.service';
import { OrderRepository } from './orders/orders.repository';
import { Orders } from './orders/orders.service';
import { OrdersController } from './orders/orders.controller';
import { PaymentConfig } from './payments/payment.config';
import { PaymentRepository } from './payments/payment.repository';
import { Gateway } from './payments/gateway';
import { Checkout } from './payments/checkout.service';
import { Settlement } from './payments/settlement.service';
import { Webhooks } from './payments/webhooks.service';
import { PaymentWorker } from './payments/payment.worker';
import { CommerceController } from './payments/commerce.controller';
import { Safety } from './common/safety';
import { HealthController, Maintenance, Metrics } from './common/observability';

@Global()
@Module({ providers: [Config, Database, Entitlements], exports: [Config, Database, Entitlements] })
export class CoreModule {}
@Module({ providers: [Identity], controllers: [IdentityController], exports: [Identity] })
export class IdentityModule {}
@Module({
  providers: [Restaurants, Translations],
  controllers: [RestaurantsController],
  exports: [Restaurants],
})
export class RestaurantsModule {}
@Module({
  imports: [RestaurantsModule],
  providers: [Guests, OrderRepository, Orders],
  controllers: [OrdersController],
  exports: [Guests, OrderRepository],
})
export class OrdersModule {}
@Module({ providers: [Billing], exports: [Billing] })
export class BillingModule {}
@Module({
  imports: [IdentityModule, RestaurantsModule, OrdersModule, BillingModule],
  providers: [PaymentConfig, PaymentRepository, Gateway, Checkout, Settlement, Webhooks, PaymentWorker],
  controllers: [CommerceController],
})
export class PaymentsModule {}
@Module({
  imports: [CoreModule, IdentityModule, RestaurantsModule, OrdersModule, BillingModule, PaymentsModule],
  providers: [Safety, Metrics, Maintenance, { provide: APP_GUARD, useClass: AccessGuard }],
  controllers: [HealthController],
})
export class AppModule {}
