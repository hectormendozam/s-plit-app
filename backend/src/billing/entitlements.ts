import { Injectable, HttpException } from '@nestjs/common';
import { Database } from '../database/database';
import { Config } from '../common/config';

@Injectable()
export class Entitlements {
  constructor(
    private readonly db: Database,
    private readonly config: Config,
  ) {}
  async isDemo(tenant: string) {
    if (!this.config.demo) return false;
    const [row] = await this.db.query<{ demo: boolean }>(
      "select slug in ('lumbre','oliva') as demo from restaurants where id=$1",
      [tenant],
    );
    return row?.demo ?? false;
  }
  async active(tenant: string) {
    return this.db.transaction(tenant, async () => {
      const [row] = await this.db.query<{ active: boolean }>(
        `select exists(select 1 from billing_accounts where tenant_id=$1 and paid_until>now()) as active`,
        [tenant],
      );
      return row.active || (await this.isDemo(tenant));
    });
  }
  async requireActive(tenant: string) {
    if (!(await this.active(tenant)))
      throw new HttpException('Activa o renueva tu plan desde Mi cuenta.', 402);
  }
}
