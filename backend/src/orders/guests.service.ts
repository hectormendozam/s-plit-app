import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../database/database';
import { hash, token } from '../common/crypto';
import { bad, unauthorized } from '../common/errors';
import { Restaurants } from '../restaurants/restaurants.service';
import { Entitlements } from '../billing/entitlements';

@Injectable()
export class Guests {
  constructor(
    private readonly db: Database,
    private readonly restaurants: Restaurants,
    private readonly entitlements: Entitlements,
  ) {}
  async session(slug: string, qr: string) {
    const tenant = await this.restaurants.tenant(slug);
    await this.entitlements.requireActive(tenant);
    return this.db.transaction(tenant, async () => {
      const [table] = await this.db.query('select id from dining_tables where qr_token=$1 and active=true', [
        qr,
      ]);
      if (!table) throw bad('Esta mesa no está disponible. Pide ayuda al personal.');
      const value = token();
      await this.db.query("insert into guest_sessions values($1,$2,$3,$4,now()+interval '4 hours')", [
        randomUUID(),
        tenant,
        table.id,
        hash(value),
      ]);
      return { token: value, expiresIn: 14400 };
    });
  }
  async identify(value: string) {
    if (typeof value !== 'string' || !value || value.length > 200) throw unauthorized();
    const [guest] = await this.db.query(
      'select * from guest_sessions where token_hash=$1 and expires_at>now()',
      [hash(value)],
    );
    if (!guest) throw unauthorized();
    return guest;
  }
}
