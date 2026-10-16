import { Injectable, HttpException } from '@nestjs/common';
import { compare, hash as passwordHash } from 'bcrypt';
import type { Request, Response } from 'express';
import { Database } from '../database/database';
import { Config } from '../common/config';
import { hash, token } from '../common/crypto';
import { unauthorized } from '../common/errors';

export interface Staff {
  id: string;
  tenantId: string;
  name: string;
  role: 'ADMIN' | 'KITCHEN';
  slug: string;
}
export type StaffRequest = Request & { staff: Staff };
@Injectable()
export class Identity {
  private readonly dummy = passwordHash(token(), 12);
  constructor(
    private readonly db: Database,
    private readonly config: Config,
  ) {}
  private cookie(value: string, response: Response, maxAge: number) {
    response.cookie('split_staff', value, {
      httpOnly: true,
      secure: this.config.secureCookie,
      sameSite: 'lax',
      path: '/api',
      maxAge,
    });
  }
  async login(
    slug: string,
    email: string,
    password: string,
    request: Request,
    response: Response,
  ): Promise<Staff> {
    if (Buffer.byteLength(password) > 72) throw unauthorized();
    const [account] = await this.db.query(
      `select a.*,r.slug from staff_accounts a join restaurants r on r.id=a.tenant_id where r.slug=$1 and a.email=$2`,
      [slug, email.trim().toLowerCase()],
    );
    const valid = await compare(password, account?.password_hash ?? (await this.dummy));
    if (!account || !valid) throw unauthorized();
    const value = token();
    await this.db.query(
      "insert into staff_sessions(token_hash,staff_id,expires_at) values($1,$2,now()+interval '8 hours')",
      [hash(value), account.id],
    );
    await this.revoke(request);
    this.cookie(value, response, 28800000);
    return this.staff(account);
  }
  async identify(request: Request): Promise<Staff> {
    const value = request.cookies?.split_staff;
    if (typeof value !== 'string' || value.length > 200) throw unauthorized();
    const [account] = await this.db.query(
      `select a.*,r.slug from staff_sessions s join staff_accounts a on a.id=s.staff_id join restaurants r on r.id=a.tenant_id where s.token_hash=$1 and s.expires_at>now()`,
      [hash(value)],
    );
    if (!account) throw unauthorized();
    const staff = this.staff(account);
    const displayed = request.get('X-Split-Tenant');
    if (displayed && displayed !== staff.tenantId)
      throw new HttpException('El restaurante cambió en otra pestaña. Actualiza antes de guardar.', 409);
    return staff;
  }
  private staff(row: Record<string, any>): Staff {
    return { id: row.id, tenantId: row.tenant_id, name: row.name, role: row.role, slug: row.slug };
  }
  async revoke(request: Request) {
    const previous = request.cookies?.split_staff;
    if (typeof previous === 'string' && previous.length <= 200)
      await this.db.query('delete from staff_sessions where token_hash=$1', [hash(previous)]);
  }
  async logout(request: Request, response: Response) {
    await this.revoke(request);
    this.cookie('', response, 0);
    return { ok: true };
  }
}
