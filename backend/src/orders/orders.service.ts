import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../database/database';
import { Config } from '../common/config';
import { hash } from '../common/crypto';
import { bad, missing } from '../common/errors';
import { Entitlements } from '../billing/entitlements';
import { Restaurants } from '../restaurants/restaurants.service';
import { Staff } from '../identity/identity.service';
import { CheckoutDto, OrdersQuery } from './orders.dto';
import { Guests } from './guests.service';
import { OrderRepository } from './orders.repository';

export function canTransition(from: string, to: string) {
  return (
    ({ SENT_TO_BAR: 'PREPARING', PREPARING: 'READY', READY: 'COMPLETED' } as Record<string, string>)[from] ===
    to
  );
}
export function fingerprint(input: CheckoutDto) {
  const items = [...input.items]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((i) => `${i.productId}:${i.quantity}`)
    .join(', ');
  return hash(`${input.guestName.trim()}|${input.notes ?? ''}|${input.tipPercent}|[${items}]`);
}

@Injectable()
export class Orders {
  constructor(
    private readonly db: Database,
    private readonly config: Config,
    private readonly entitlements: Entitlements,
    private readonly restaurants: Restaurants,
    private readonly guests: Guests,
    readonly repository: OrderRepository,
  ) {}
  async staffData(staff: Staff) {
    return this.db.transaction(staff.tenantId, async () => {
      const page = await this.repository.page(Object.assign(new OrdersQuery(), { limit: 200 }));
      return {
        restaurant: await this.restaurants.restaurant(staff.tenantId),
        products: await this.restaurants.products(),
        tables: await this.restaurants.tables(),
        orders: page.items,
        pagination: { total: page.total, hasMore: page.hasMore },
        summary: await this.repository.summary(),
        demo: await this.entitlements.isDemo(staff.tenantId),
        staff,
      };
    });
  }
  async kitchen(staff: Staff) {
    return this.db.transaction(staff.tenantId, async () => ({
      restaurant: await this.restaurants.restaurant(staff.tenantId),
      products: [],
      tables: [],
      orders: await this.repository.kitchen(),
      staff,
      demo: await this.entitlements.isDemo(staff.tenantId),
    }));
  }
  async page(staff: Staff, query: OrdersQuery) {
    return this.db.transaction(staff.tenantId, () => this.repository.page(query));
  }
  async guestOrders(slug: string, value: string) {
    return this.db.transaction(await this.restaurants.tenant(slug), async () =>
      this.repository.guest((await this.guests.identify(value)).id),
    );
  }
  async checkout(slug: string, value: string, input: CheckoutDto) {
    const tenant = await this.restaurants.tenant(slug);
    await this.entitlements.requireActive(tenant);
    return this.db.transaction(tenant, async () => {
      const guest = await this.guests.identify(value);
      await this.db.query('select id from guest_sessions where id=$1 for update', [guest.id]);
      const requestHash = fingerprint(input);
      const [existing] = await this.db.query(
        'select id,request_hash from orders where guest_id=$1 and request_key=$2',
        [guest.id, input.requestKey],
      );
      if (existing) {
        if (existing.request_hash !== requestHash)
          throw bad('Este intento de pago ya corresponde a otro carrito.');
        return this.repository.one(existing.id);
      }
      if (!(await this.restaurants.restaurant(tenant)).acceptingOrders)
        throw bad('El restaurante pausó los pedidos. Inténtalo más tarde.');
      const [table] = await this.db.query('select active from dining_tables where id=$1', [guest.table_id]);
      if (!table?.active) throw bad('La mesa ya no acepta pedidos.');
      const ids = input.items.map((item) => item.productId);
      if (new Set(ids).size !== ids.length) throw bad('Un producto aparece más de una vez.');
      const products = await this.db.query(
        'select * from products where id=ANY($1::uuid[]) and available=true order by id for share',
        [ids],
      );
      if (products.length !== ids.length)
        throw bad('Un producto ya no está disponible. Actualiza tu carrito.');
      const items = input.items.map((item) => ({
        ...item,
        product: products.find((product) => product.id === item.productId)!,
      }));
      const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
      if (subtotal > 10000000) throw bad('El pedido supera el límite de $100,000 MXN antes de propina.');
      const tip = Math.round((subtotal * input.tipPercent) / 100);
      const id = randomUUID();
      await this.db.query(
        `insert into orders(id,tenant_id,guest_id,table_id,guest_name,notes,status,payment_status,subtotal,tip,total,request_key,request_hash)
        values($1,$2,$3,$4,$5,$6,'PAYMENT_PENDING','PENDING',$7,$8,$9,$10,$11)`,
        [
          id,
          tenant,
          guest.id,
          guest.table_id,
          input.guestName.trim(),
          input.notes ?? '',
          subtotal,
          tip,
          subtotal + tip,
          input.requestKey,
          requestHash,
        ],
      );
      await this.db.query(
        `insert into order_items(id,tenant_id,order_id,product_id,name,unit_price,quantity)
        select x.id,$1::uuid,$2::uuid,x.product_id,x.name,x.unit_price,x.quantity from jsonb_to_recordset($3::jsonb) as x(id uuid,product_id uuid,name text,unit_price int,quantity int)`,
        [
          tenant,
          id,
          JSON.stringify(
            items.map((item) => ({
              id: randomUUID(),
              product_id: item.productId,
              name: item.product.name,
              unit_price: item.product.price,
              quantity: item.quantity,
            })),
          ),
        ],
      );
      await this.repository.event(tenant, id, 'PAYMENT_PENDING');
      return this.repository.one(id);
    });
  }
  async demoPay(slug: string, value: string, id: string, success: boolean) {
    if (!this.config.demo) throw missing();
    const tenant = await this.restaurants.tenant(slug);
    if (!(await this.entitlements.isDemo(tenant))) throw missing();
    return this.db.transaction(tenant, async () => {
      const guest = await this.guests.identify(value);
      const [order] = await this.db.query(
        'select status,payment_status from orders where id=$1 and guest_id=$2 for update',
        [id, guest.id],
      );
      if (!order) throw missing();
      if (order.payment_status === 'PAID') return this.repository.one(id);
      if (order.status !== 'PAYMENT_PENDING') throw bad('Este pedido ya no se puede pagar.');
      if (success) {
        await this.db.query(
          "update orders set payment_status='PAID',status='SENT_TO_BAR',updated_at=now() where id=$1",
          [id],
        );
        await this.repository.event(tenant, id, 'DEMO_PAYMENT_CONFIRMED');
        await this.repository.event(tenant, id, 'SENT_TO_BAR');
      } else {
        await this.db.query("update orders set payment_status='FAILED',updated_at=now() where id=$1", [id]);
        await this.repository.event(tenant, id, 'DEMO_PAYMENT_FAILED');
      }
      return this.repository.one(id);
    });
  }
  async transition(staff: Staff, id: string, next: string) {
    return this.db.transaction(staff.tenantId, async () => {
      const [order] = await this.db.query('select status,payment_status from orders where id=$1 for update', [
        id,
      ]);
      if (!order) throw missing();
      if (order.status !== next) {
        if (order.payment_status !== 'PAID' || !canTransition(order.status, next))
          throw bad('Ese cambio de estado no está permitido.');
        await this.db.query('update orders set status=$1,updated_at=now() where id=$2', [next, id]);
        await this.repository.event(staff.tenantId, id, next);
      }
      const result = await this.repository.one(id);
      return staff.role === 'KITCHEN' ? this.repository.forKitchen(result) : result;
    });
  }
  async refund(staff: Staff, id: string) {
    if (!(await this.entitlements.isDemo(staff.tenantId)))
      throw bad('Los reembolsos reales se gestionan desde la pasarela de pagos.');
    return this.db.transaction(staff.tenantId, async () => {
      const [order] = await this.db.query('select payment_status from orders where id=$1 for update', [id]);
      if (!order) throw missing();
      if (order.payment_status === 'REFUNDED') return this.repository.one(id);
      if (order.payment_status !== 'PAID') throw bad('Este pedido no tiene un pago confirmado.');
      await this.db.query(
        "update orders set status='CANCELLED',payment_status='REFUNDED',updated_at=now() where id=$1",
        [id],
      );
      await this.repository.event(staff.tenantId, id, 'DEMO_REFUNDED');
      return this.repository.one(id);
    });
  }
}
