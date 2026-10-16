import { Injectable } from '@nestjs/common';
import { hash } from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { Database, camel } from '../database/database';
import { Entitlements } from './entitlements';
import { SignupDto } from '../identity/identity.dto';
import { Staff } from '../identity/identity.service';
import { bad } from '../common/errors';

export const SETUP = 1_000_000;
export const MONTHLY = 150_000;
export const TERMS = '2026-09-20';
@Injectable()
export class Billing {
  constructor(
    private readonly db: Database,
    private readonly entitlements: Entitlements,
  ) {}
  async register(input: SignupDto) {
    if (Buffer.byteLength(input.password) > 72) throw bad('La contraseña no puede superar 72 bytes.');
    if (['lumbre', 'oliva', 'admin', 'api', 'www', 's-plit'].includes(input.slug))
      throw bad('Elige otra dirección para tu restaurante.');
    const password = await hash(input.password, 12);
    const tenant = randomUUID();
    return this.db.transaction(tenant, async () => {
      await this.db.query(
        `insert into restaurants(id,slug,name,tagline,logo_text,accepting_orders) values($1,$2,$3,'Bienvenido a nuestra mesa',$4,false)`,
        [tenant, input.slug, input.name.trim(), Array.from(input.name.trim())[0]],
      );
      await this.db.query(`insert into staff_accounts values($1,$2,$3,$4,$5,'ADMIN')`, [
        randomUUID(),
        tenant,
        input.email.trim().toLowerCase(),
        input.name.trim(),
        password,
      ]);
      await this.db.query('insert into billing_accounts(tenant_id,terms_version) values($1,$2)', [
        tenant,
        TERMS,
      ]);
      return tenant;
    });
  }
  async account(staff: Staff) {
    return this.db.transaction(staff.tenantId, async () => {
      const [billing] = await this.db.query(
        'select paid_until,activated_at,terms_version from billing_accounts where tenant_id=$1',
        [staff.tenantId],
      );
      return {
        staff,
        active: await this.entitlements.active(staff.tenantId),
        demo: await this.entitlements.isDemo(staff.tenantId),
        billing: billing ? camel(billing) : null,
        setup: SETUP,
        monthly: MONTHLY,
        currency: 'MXN',
        renewalMode: 'MANUAL',
      };
    });
  }
}
