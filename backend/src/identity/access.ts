import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Identity, StaffRequest } from './identity.service';
import { Entitlements } from '../billing/entitlements';
import { forbidden } from '../common/errors';

type Policy = { public?: true; admin?: boolean; active?: boolean };
export const Public = () => SetMetadata('split:access', { public: true } satisfies Policy);
export const Access = (admin = false, active = false) =>
  SetMetadata('split:access', { admin, active } satisfies Policy);
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identity: Identity,
    private readonly entitlements: Entitlements,
  ) {}
  async canActivate(context: ExecutionContext) {
    const policy = this.reflector.getAllAndOverride<Policy>('split:access', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (policy?.public) return true;
    if (!policy) throw forbidden(); // New routes are denied until their access policy is explicit.
    const request = context.switchToHttp().getRequest<StaffRequest>();
    request.staff = await this.identity.identify(request);
    if (policy.admin && request.staff.role !== 'ADMIN') throw forbidden();
    if (policy.active) await this.entitlements.requireActive(request.staff.tenantId);
    return true;
  }
}
