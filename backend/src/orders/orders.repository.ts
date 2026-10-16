import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database, camel } from '../database/database';
import { Config } from '../common/config';
import { missing } from '../common/errors';
import { OrdersQuery } from './orders.dto';

export interface OrderItem {
  productId: string;
  name: string;
  unitPrice?: number;
  quantity: number;
}
export interface Order {
  id: string;
  number: number;
  guestName: string;
  notes: string;
  status: string;
  paymentStatus: string;
  subtotal?: number;
  tip?: number;
  total?: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
  tableNumber: number;
  items: OrderItem[];
}
const FIELDS =
  'o.id,o.number,o.guest_name,o.notes,o.status,o.payment_status,o.subtotal,o.tip,o.total,o.currency,o.created_at,o.updated_at,t.number as table_number';
@Injectable()
export class OrderRepository {
  constructor(
    private readonly db: Database,
    private readonly config: Config,
  ) {}
  private async withItems(rows: Record<string, any>[]): Promise<Order[]> {
    if (!rows.length) return [];
    const items = await this.db.query(
      'select order_id,product_id,name,unit_price,quantity from order_items where order_id=ANY($1::uuid[]) order by name',
      [rows.map((row) => row.id)],
    );
    const grouped = new Map<string, OrderItem[]>();
    for (const { order_id, ...item } of items) {
      const list = grouped.get(order_id) ?? [];
      list.push(camel<OrderItem>(item));
      grouped.set(order_id, list);
    }
    return rows.map((row) => ({ ...camel<Omit<Order, 'items'>>(row), items: grouped.get(row.id) ?? [] }));
  }
  async one(id: string) {
    const orders = await this.withItems(
      await this.db.query(
        `select ${FIELDS} from orders o join dining_tables t on t.id=o.table_id where o.id=$1`,
        [id],
      ),
    );
    if (!orders.length) throw missing();
    return orders[0];
  }
  async guest(guest: string) {
    return this.withItems(
      await this.db.query(
        `select ${FIELDS} from orders o join dining_tables t on t.id=o.table_id where o.guest_id=$1 order by o.created_at desc,o.id desc limit 200`,
        [guest],
      ),
    );
  }
  async page(query: OrdersQuery) {
    const values = [query.status, `%${query.search.replace(/[\\%_]/g, '\\$&')}%`];
    const where = `($1='ALL' or ($1='ACTIVE' and o.status in ('SENT_TO_BAR','PREPARING','READY')) or o.status=$1)
      and (o.number::text ilike $2 or o.guest_name ilike $2 or t.number::text ilike $2)`;
    const [count] = await this.db.query(
      `select count(*)::int as total from orders o join dining_tables t on t.id=o.table_id where ${where}`,
      values,
    );
    const rows = await this.db.query(
      `select ${FIELDS} from orders o join dining_tables t on t.id=o.table_id where ${where} order by o.created_at desc,o.id desc limit $3 offset $4`,
      [...values, query.limit, (query.page - 1) * query.limit],
    );
    return {
      items: await this.withItems(rows),
      total: count.total as number,
      page: query.page,
      pageSize: query.limit,
      hasMore: query.page * query.limit < count.total,
    };
  }
  async kitchen() {
    // Never hide an unfinished paid order merely because it is older than one day.
    return (
      await this.withItems(
        await this.db.query(
          `select ${FIELDS} from orders o join dining_tables t on t.id=o.table_id where o.payment_status='PAID' and
      (o.status in ('SENT_TO_BAR','PREPARING','READY') or o.created_at>=date_trunc('day',now() at time zone $1) at time zone $1) order by o.created_at`,
          [this.config.timezone],
        ),
      )
    ).map((order) => this.forKitchen(order));
  }
  forKitchen(order: Order): Order {
    const { subtotal, tip, total, ...rest } = order;
    return { ...rest, items: order.items.map(({ unitPrice, ...item }) => item) };
  }
  async event(tenant: string, order: string, event: string) {
    await this.db.query('insert into order_events(id,tenant_id,order_id,event) values($1,$2,$3,$4)', [
      randomUUID(),
      tenant,
      order,
      event,
    ]);
  }
  async summary() {
    const values = [this.config.timezone];
    const today = "created_at>=date_trunc('day',now() at time zone $1) at time zone $1";
    const [totals] = await this.db.query(
      `select count(*)::int as orders,count(*) filter(where payment_status='PAID')::int as paid_orders,
      coalesce(sum(total) filter(where payment_status='PAID'),0)::bigint::text as revenue from orders where ${today}`,
      values,
    );
    const popular = await this.db.query(
      `select i.product_id,i.name,p.image,sum(i.quantity)::int as quantity,sum(i.unit_price::bigint*i.quantity)::text as total from order_items i join orders o on o.id=i.order_id join products p on p.id=i.product_id
      where o.payment_status='PAID' and o.${today} group by i.product_id,i.name,p.image order by quantity desc limit 3`,
      values,
    );
    const hourly = await this.db.query(
      `select date_trunc('hour',created_at) as hour,sum(total)::text as value from orders where payment_status='PAID' and created_at>=date_trunc('hour',now())-interval '6 hours' group by 1 order by 1`,
    );
    const [active] = await this.db.query(
      "select count(*)::int as count from orders where status in ('SENT_TO_BAR','PREPARING','READY')",
    );
    return {
      orders: totals.orders,
      paidOrders: totals.paid_orders,
      activeOrders: active.count,
      revenue: Number(totals.revenue),
      average: totals.paid_orders ? Math.round(Number(totals.revenue) / totals.paid_orders) : 0,
      popular: popular.map((row) => ({ ...camel(row), total: Number(row.total) })),
      hourly: hourly.map((row) => ({ hour: row.hour.toISOString(), value: Number(row.value) })),
      timezone: this.config.timezone,
    };
  }
}
