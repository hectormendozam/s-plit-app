import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database, camel } from '../database/database';
import { Config } from '../common/config';
import { Entitlements } from '../billing/entitlements';
import { missing } from '../common/errors';
import { ProductDto, TableDto, ThemeDto } from './restaurants.dto';
import { Translations } from './translations.service';

@Injectable()
export class Restaurants {
  constructor(
    private readonly db: Database,
    private readonly config: Config,
    private readonly entitlements: Entitlements,
    private readonly translations: Translations,
  ) {}
  async tenant(slug: string): Promise<string> {
    const [restaurant] = await this.db.query('select id from restaurants where slug=$1', [slug]);
    if (!restaurant) throw missing();
    return restaurant.id;
  }
  async restaurant(tenant: string) {
    const [row] = await this.db.query('select * from restaurants where id=$1', [tenant]);
    if (!row) throw missing();
    return camel<Record<string, any>>(row);
  }
  async products() {
    return (await this.db.query('select * from products order by featured desc,category,name')).map((row) =>
      camel(row),
    );
  }
  async tables() {
    return (
      await this.db
        .query(`select t.*,coalesce(o.active_orders,0)::int as active_orders from dining_tables t left join
      (select table_id,count(*) as active_orders from orders where status in ('SENT_TO_BAR','PREPARING','READY') group by table_id) o on o.table_id=t.id order by t.number`)
    ).map((row) => camel(row));
  }
  async menu(slug: string, qr?: string) {
    const tenant = await this.tenant(slug);
    return this.db.transaction(tenant, async () => {
      const restaurant = await this.restaurant(tenant);
      if (!(await this.entitlements.active(tenant))) restaurant.acceptingOrders = false;
      let table = null;
      if (qr) {
        const [row] = await this.db.query(
          'select id,number,seats,active from dining_tables where qr_token=$1',
          [qr],
        );
        if (!row) throw missing();
        table = camel(row);
      }
      return {
        restaurant,
        products: await this.products(),
        table,
        demo: await this.entitlements.isDemo(tenant),
      };
    });
  }
  async product(tenant: string, input: ProductDto, id: string = randomUUID(), update = false) {
    return this.db.transaction(tenant, async () => {
      const curated = this.translations.product(input);
      const values = [
        input.name.trim(),
        input.description,
        input.category.trim(),
        input.price,
        input.image,
        input.available,
        input.featured,
        input.nameEn?.trim() || curated?.nameEn || null,
        input.descriptionEn?.trim() || curated?.descriptionEn || null,
        input.categoryEn?.trim() || curated?.categoryEn || null,
      ];
      if (update) {
        const rows = await this.db.query(
          'update products set name=$1,description=$2,category=$3,price=$4,image=$5,available=$6,featured=$7,name_en=coalesce($8,name_en),description_en=coalesce($9,description_en),category_en=coalesce($10,category_en) where id=$11 returning id',
          [...values, id],
        );
        if (!rows.length) throw missing();
      } else
        await this.db.query(
          'insert into products(name,description,category,price,image,available,featured,name_en,description_en,category_en,id,tenant_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [...values, id, tenant],
        );
      return { id };
    });
  }
  async theme(tenant: string, input: ThemeDto) {
    await this.db.query(
      'update restaurants set name=$1,tagline=$2,primary_color=$3,background_color=$4,logo_text=$5,accepting_orders=$6 where id=$7',
      [
        input.name.trim(),
        input.tagline,
        input.primaryColor,
        input.backgroundColor,
        input.logoText,
        input.acceptingOrders,
        tenant,
      ],
    );
    return { ok: true };
  }
  async table(tenant: string, input: TableDto, id: string = randomUUID(), update = false) {
    return this.db.transaction(tenant, async () => {
      if (update) {
        const rows = await this.db.query(
          'update dining_tables set number=$1,seats=$2,active=$3 where id=$4 returning id',
          [input.number, input.seats, input.active, id],
        );
        if (!rows.length) throw missing();
      } else
        await this.db.query('insert into dining_tables values($1,$2,$3,$4,$5,$6)', [
          id,
          tenant,
          input.number,
          input.seats,
          randomUUID(),
          input.active,
        ]);
      return { id };
    });
  }
}
