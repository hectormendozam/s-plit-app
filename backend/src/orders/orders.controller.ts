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
  Req,
} from '@nestjs/common';
import { Access, Public } from '../identity/access';
import { StaffRequest } from '../identity/identity.service';
import { SessionDto } from '../restaurants/restaurants.dto';
import { CheckoutDto, DemoPaymentDto, OrdersQuery, TransitionDto } from './orders.dto';
import { Guests } from './guests.service';
import { Orders } from './orders.service';

@Controller()
export class OrdersController {
  constructor(
    private readonly orders: Orders,
    private readonly guests: Guests,
  ) {}
  @Access(true, true) @Get('staff/data') data(@Req() req: StaffRequest) {
    return this.orders.staffData(req.staff);
  }
  @Access() @Get('staff/kitchen') kitchen(@Req() req: StaffRequest) {
    return this.orders.kitchen(req.staff);
  }
  @Access(true, true) @Get('staff/orders') page(@Req() req: StaffRequest, @Query() query: OrdersQuery) {
    return this.orders.page(req.staff, query);
  }
  @Access()
  @Post('staff/orders/:id/status')
  @HttpCode(200)
  status(@Param('id', ParseUUIDPipe) id: string, @Body() input: TransitionDto, @Req() req: StaffRequest) {
    return this.orders.transition(req.staff, id, input.status);
  }
  @Access(true, true)
  @Post('staff/orders/:id/refund')
  @HttpCode(200)
  refund(@Param('id', ParseUUIDPipe) id: string, @Req() req: StaffRequest) {
    return this.orders.refund(req.staff, id);
  }
  @Public()
  @Post('public/:slug/session')
  @HttpCode(200)
  session(@Param('slug') slug: string, @Body() input: SessionDto) {
    return this.guests.session(slug, input.qrToken);
  }
  @Public()
  @Post('public/:slug/orders')
  @HttpCode(200)
  checkout(@Param('slug') slug: string, @Headers('X-Guest-Token') token: string, @Body() input: CheckoutDto) {
    return this.orders.checkout(slug, token, input);
  }
  @Public()
  @Get('public/:slug/orders')
  ordersForGuest(@Param('slug') slug: string, @Headers('X-Guest-Token') token: string) {
    return this.orders.guestOrders(slug, token);
  }
  @Public()
  @Post('public/:slug/orders/:id/demo-payment')
  @HttpCode(200)
  demoPay(
    @Param('slug') slug: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('X-Guest-Token') token: string,
    @Body() input: DemoPaymentDto,
  ) {
    return this.orders.demoPay(slug, token, id, input.success);
  }
}
