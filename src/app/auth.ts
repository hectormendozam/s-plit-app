import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { api, ApiFailure, AppStore } from './store';
import { Staff } from './models';

export interface AccountData {
  staff: Staff;
  active: boolean;
  demo: boolean;
  billing: { paidUntil: string | null; activatedAt: string | null } | null;
  setup: number;
  monthly: number;
  providers: string[];
  dinerProviders: string[];
  renewalMode: string;
}
export const accountGuard: CanActivateFn = async (route) => {
  const router = inject(Router),
    store = inject(AppStore);
  try {
    const account = await api<AccountData>('/account');
    if (route.data['workspace']) {
      if (!account.active && route.data['admin']) return router.parseUrl('/cuenta');
      if (route.data['admin'] && account.staff.role !== 'ADMIN') return router.parseUrl('/cocina');
      const view = route.data['admin'] ? 'data' : 'kitchen';
      if (store.view !== view || store.data()?.restaurant.id !== account.staff.tenantId)
        store.resetWorkspace(view);
      await store.refresh();
      store.loading.set(false);
    }
    return true;
  } catch (e) {
    store.data.set(null);
    store.loading.set(false);
    return router.parseUrl(e instanceof ApiFailure && e.status === 402 ? '/cuenta' : '/iniciar-sesion');
  }
};
export function redirectCheckout(url: string) {
  const target = new URL(url);
  if (
    target.protocol !== 'https:' ||
    target.username ||
    target.password ||
    target.port ||
    ![
      'checkout.stripe.com',
      'www.mercadopago.com.mx',
      'www.mercadopago.com',
      'sandbox.mercadopago.com.mx',
      'sandbox.mercadopago.com',
    ].includes(target.hostname)
  )
    throw new Error('La dirección de pago no es válida.');
  location.assign(target.href);
}
