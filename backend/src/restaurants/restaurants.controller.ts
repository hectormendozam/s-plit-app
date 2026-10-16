import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { Access, Public } from '../identity/access';
import { StaffRequest } from '../identity/identity.service';
import { ProductDto, TableDto, ThemeDto } from './restaurants.dto';
import { Restaurants } from './restaurants.service';

@Controller()
export class RestaurantsController {
  constructor(private readonly restaurants: Restaurants) {}
  @Public()
  @Get('public/:slug/menu')
  menu(@Param('slug') slug: string, @Query('table', new ParseUUIDPipe({ optional: true })) qr?: string) {
    return this.restaurants.menu(slug, qr);
  }
  @Access(true, true)
  @Post('staff/products')
  @HttpCode(200)
  createProduct(@Body() input: ProductDto, @Req() req: StaffRequest) {
    return this.restaurants.product(req.staff.tenantId, input);
  }
  @Access(true, true)
  @Put('staff/products/:id')
  updateProduct(@Param('id', ParseUUIDPipe) id: string, @Body() input: ProductDto, @Req() req: StaffRequest) {
    return this.restaurants.product(req.staff.tenantId, input, id, true);
  }
  @Access(true, true)
  @Put('staff/theme')
  theme(@Body() input: ThemeDto, @Req() req: StaffRequest) {
    return this.restaurants.theme(req.staff.tenantId, input);
  }
  @Access(true, true)
  @Post('staff/tables')
  @HttpCode(200)
  createTable(@Body() input: TableDto, @Req() req: StaffRequest) {
    return this.restaurants.table(req.staff.tenantId, input);
  }
  @Access(true, true)
  @Put('staff/tables/:id')
  updateTable(@Param('id', ParseUUIDPipe) id: string, @Body() input: TableDto, @Req() req: StaffRequest) {
    return this.restaurants.table(req.staff.tenantId, input, id, true);
  }
}
