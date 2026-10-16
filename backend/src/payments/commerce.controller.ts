import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  RawBodyRequest,
  Req,
  Res,
} from '@nestjs/common';
import { IsIn } from 'class-validator';
import type { Request, Response } from 'express';
import { Billing } from '../billing/billing.service';
import { Entitlements } from '../billing/entitlements';
import { Access, Public } from '../identity/access';
import { SignupDto } from '../identity/identity.dto';
import { Identity, StaffRequest } from '../identity/identity.service';
import { Restaurants } from '../restaurants/restaurants.service';
import { Checkout } from './checkout.service';
import { PaymentConfig, Provider } from './payment.config';
import { Webhooks } from './webhooks.service';

export class ProviderDto {
  @IsIn(['stripe', 'mercadopago']) provider!: Provider;
}
@Controller()
export class CommerceController {
  constructor(
    private readonly identity: Identity,
    private readonly billing: Billing,
    private readonly entitlements: Entitlements,
    private readonly checkout: Checkout,
    private readonly config: PaymentConfig,
    private readonly restaurants: Restaurants,
    private readonly webhooks: Webhooks,
  ) {}
  @Public()
  @Post('auth/register')
  @HttpCode(200)
  async register(@Body() input: SignupDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tenantId = await this.billing.register(input);
    await this.identity.login(input.slug, input.email, input.password, req, res);
    return { tenantId, requiresPayment: true };
  }
  @Access()
  @Get('account')
  async account(@Req() req: StaffRequest) {
    return {
      ...(await this.billing.account(req.staff)),
      providers: req.staff.role === 'ADMIN' ? this.config.available(req.staff.tenantId, false) : [],
      dinerProviders: req.staff.role === 'ADMIN' ? this.config.available(req.staff.tenantId, true) : [],
    };
  }
  @Access(true)
  @Post('account/checkout')
  @HttpCode(200)
  bill(@Body() input: ProviderDto, @Req() req: StaffRequest) {
    return this.checkout.open(req.staff.tenantId, input.provider);
  }
  @Access(true)
  @Get('account/payment-attempts')
  attempts(@Req() req: StaffRequest) {
    return this.webhooks.attempts(req.staff.tenantId);
  }
  @Access(true)
  @Post('account/payment-attempts/:id/reconcile')
  @HttpCode(200)
  reconcile(@Req() req: StaffRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.webhooks.retry(req.staff.tenantId, id);
  }
  @Public()
  @Get('public/:slug/payment-methods')
  async methods(@Param('slug') slug: string) {
    const tenant = await this.restaurants.tenant(slug);
    return {
      providers: (await this.entitlements.active(tenant)) ? this.config.available(tenant, true) : [],
      demo: await this.entitlements.isDemo(tenant),
    };
  }
  @Public()
  @Post('public/:slug/orders/:id/checkout')
  @HttpCode(200)
  async diner(
    @Param('slug') slug: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('X-Guest-Token') value: string,
    @Body() input: ProviderDto,
  ) {
    return this.checkout.open(await this.restaurants.tenant(slug), input.provider, id, value);
  }
  @Public()
  @Post('webhooks/stripe')
  @HttpCode(200)
  async stripe(@Req() req: RawBodyRequest<Request>, @Headers('Stripe-Signature') signature: string) {
    await this.webhooks.stripe(req.rawBody ?? Buffer.alloc(0), signature);
    return { received: true };
  }
  @Public()
  @Post('webhooks/mercadopago')
  @HttpCode(200)
  async mercado(
    @Query('attempt', ParseUUIDPipe) id: string,
    @Query('data.id') dataId: string,
    @Headers('x-request-id') requestId: string,
    @Headers('x-signature') signature: string,
  ) {
    await this.webhooks.mercado(id, dataId, requestId, signature);
    return { received: true };
  }
}
