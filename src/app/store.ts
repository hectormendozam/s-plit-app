import { Injectable, computed, signal } from '@angular/core';
import { Staff, StaffData } from './models';
import { transport } from './transport';
import { Router } from '@angular/router';
import { inject } from '@angular/core';

export class ApiFailure extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
let displayedRestaurant: string | undefined;
export function displayRestaurant(tenantId: string | undefined) {
  displayedRestaurant = tenantId;
}
export async function api<T>(path: string, method = 'GET', body?: unknown, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await transport('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { 'X-Guest-Token': token } : {}),
        ...(displayedRestaurant &&
        (path.startsWith('/staff/') || path.startsWith('/account/')) &&
        method !== 'GET'
          ? { 'X-Split-Tenant': displayedRestaurant }
          : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure('Sin conexión. Revisa tu red y vuelve a intentarlo.', 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ApiFailure(
      data.message || 'No se pudo completar la acción. Inténtalo de nuevo.',
      response.status,
    );
  return data as T;
}
@Injectable({ providedIn: 'root' })
export class AppStore {
  private router = inject(Router);
  view: 'data' | 'kitchen' = 'data';
  data = signal<StaffData | null>(null);
  online = signal(true);
  busy = signal(false);
  loading = signal(true);
  needsLogin = signal(false);
  demo = signal(false);
  message = signal('');
  messageError = signal(false);
  orders = computed(() => this.data()?.orders ?? []);
  activeOrders = computed(() =>
    this.orders().filter((o) => ['SENT_TO_BAR', 'PREPARING', 'READY'].includes(o.status)),
  );
  todayOrders = computed(() =>
    this.orders().filter((o) => new Date(o.createdAt).toDateString() === new Date().toDateString()),
  );
  paidToday = computed(() => this.todayOrders().filter((o) => o.paymentStatus === 'PAID'));
  restaurant = computed(() => this.data()?.restaurant);
  guestUrl = computed(
    () =>
      '/menu/' +
      (this.restaurant()?.slug ?? 'lumbre') +
      '?mesa=' +
      (this.data()?.tables.find((t) => t.active)?.qrToken ?? ''),
  );
  private start?: Promise<void>;
  private refreshVersion = 0;
  private toastTimer?: ReturnType<typeof setTimeout>;
  initialize(): Promise<void> {
    return (this.start ??= (async () => {
      try {
        const health = await api<{ demo: boolean }>('/health');
        this.demo.set(health.demo);
        try {
          await this.refresh();
        } catch (e) {
          throw e;
        }
      } catch (e) {
        this.needsLogin.set(true);
        if (!(e instanceof ApiFailure && e.status === 401)) this.notifyError(e);
      } finally {
        this.loading.set(false);
      }
    })());
  }
  async refresh() {
    const version = ++this.refreshVersion,
      view = this.view;
    try {
      const data = await api<StaffData>('/staff/' + view);
      if (version !== this.refreshVersion || view !== this.view) return;
      this.data.set(data);
      displayRestaurant(data.restaurant.id);
      this.demo.set(data.demo);
      this.online.set(true);
      this.needsLogin.set(false);
    } catch (e) {
      if (version !== this.refreshVersion) return;
      this.online.set(false);
      if (e instanceof ApiFailure && [401, 402, 403].includes(e.status)) {
        this.data.set(null);
        this.needsLogin.set(true);
        void this.router.navigateByUrl(
          e.status === 402 ? '/cuenta' : e.status === 403 ? '/cocina' : '/iniciar-sesion',
        );
      }
      throw e;
    }
  }
  resetWorkspace(view: 'data' | 'kitchen' = this.view) {
    this.refreshVersion++;
    this.view = view;
    this.data.set(null);
    this.loading.set(true);
  }
  async switchRestaurant(slug: string) {
    await api<Staff>('/auth/demo', 'POST', { slug, role: 'ADMIN' });
    localStorage.setItem('split.restaurant', slug);
    this.resetWorkspace('data');
    try {
      await this.refresh();
    } catch (e) {
      this.needsLogin.set(true);
      throw e;
    } finally {
      this.loading.set(false);
    }
  }
  async login(slug: string, email: string, password: string) {
    await this.action(async () => {
      await api('/auth/login', 'POST', { slug, email, password });
      await this.refresh();
    });
  }
  async logout() {
    await api('/auth/logout', 'POST', {});
    this.refreshVersion++;
    this.data.set(null);
    displayedRestaurant = undefined;
    this.needsLogin.set(true);
    this.start = undefined;
    await this.router.navigateByUrl('/iniciar-sesion');
  }
  async action(work: () => Promise<unknown>, success = ''): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await work();
      if (success) this.notify(success);
      return true;
    } catch (e) {
      this.notifyError(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
  notify(message: string, error = false) {
    clearTimeout(this.toastTimer);
    this.message.set(message);
    this.messageError.set(error);
    this.toastTimer = setTimeout(() => this.message.set(''), 5000);
  }
  notifyError(e: unknown) {
    this.notify(e instanceof Error ? e.message : 'Ocurrió un error.', true);
  }
}
