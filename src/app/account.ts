import { Component, inject, signal, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { api, AppStore, displayRestaurant } from './store';
import { presentationMode } from './transport';
import { Icon } from './ui';
import { CookieBanner } from './marketing';
import { money } from './models';
import { AccountData, redirectCheckout } from './auth';
import { VisiblePoller } from './polling';

interface PaymentAttempt {
  id: string;
  purpose: string;
  provider: string;
  amount: number;
  status: string;
  createdAt: string;
  paidAt: string | null;
  failedEvents: number;
}
@Component({
  selector: 'split-account',
  imports: [FormsModule, RouterLink, Icon, CookieBanner],
  templateUrl: './account.html',
  styleUrl: './account.css',
})
export class AccountPage implements OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private store = inject(AppStore);
  mode = this.route.snapshot.data['mode'] || 'login';
  presentation = presentationMode;
  busy = signal(false);
  error = signal('');
  account = signal<AccountData | null>(null);
  preview = signal(false);
  demo = signal(false);
  loading = signal(false);
  name = '';
  slug = '';
  email = '';
  password = '';
  terms = false;
  money = money;
  constructor() {
    if (this.mode === 'account') void this.refresh();
    else if (this.mode === 'demo') void this.demoLogin();
    else
      void api<{ demo: boolean }>('/health')
        .then((h) => this.demo.set(h.demo))
        .catch(() => {});
  }
  attempts = signal<PaymentAttempt[]>([]);
  private refreshing = false;
  timer = new VisiblePoller(
    () => this.refresh(false),
    this.route.snapshot.queryParamMap.has('pago') ? 5000 : 30000,
    () => this.mode === 'account' && !this.busy(),
  );
  async refresh(showLoading = true) {
    if (this.refreshing) return;
    this.refreshing = true;
    if (showLoading) this.loading.set(true);
    try {
      const a = await api<AccountData>('/account');
      if (this.account()?.staff.tenantId !== a.staff.tenantId) this.attempts.set([]);
      this.account.set(a);
      displayRestaurant(a.staff.tenantId);
      if (a.staff.role === 'ADMIN' && !a.demo && !this.presentation)
        this.attempts.set(await api<PaymentAttempt[]>('/account/payment-attempts'));
      else this.attempts.set([]);
      this.error.set('');
    } catch (e) {
      this.fail(e);
      if (!showLoading) throw e;
    } finally {
      this.loading.set(false);
      this.refreshing = false;
    }
  }
  async reconcile(attempt: PaymentAttempt) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await api('/account/payment-attempts/' + attempt.id + '/reconcile', 'POST', {});
      this.error.set('');
      await this.refresh(false);
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }
  purpose(value: string) {
    return value === 'DINER'
      ? 'Pedido de comensal'
      : value === 'SAAS_SETUP'
        ? 'Implementación y primer mes'
        : 'Renovación mensual';
  }
  async submit() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (this.mode === 'signup') {
        if (!this.terms) throw new Error('Debes leer y aceptar las condiciones y el aviso de privacidad.');
        if (new TextEncoder().encode(this.password).length > 72)
          throw new Error('La contraseña no puede superar 72 bytes.');
        if (this.presentation) {
          this.preview.set(true);
          return;
        }
        await api('/auth/register', 'POST', {
          name: this.name.trim(),
          slug: this.slug.trim(),
          email: this.email.trim(),
          password: this.password,
          acceptedTerms: this.terms,
        });
        this.password = '';
        await this.router.navigateByUrl('/cuenta');
      } else {
        await api('/auth/login', 'POST', { slug: this.slug, email: this.email, password: this.password });
        this.password = '';
        const a = await api<AccountData>('/account');
        await this.router.navigateByUrl(
          !a.active ? '/cuenta' : a.staff.role === 'ADMIN' ? '/resumen' : '/cocina',
        );
      }
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
      this.password = '';
    }
  }
  async demoLogin() {
    this.busy.set(true);
    try {
      await api('/auth/demo', 'POST', { slug: 'lumbre', role: 'ADMIN' });
      await this.router.navigateByUrl('/resumen');
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }
  async pay(provider: string) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const p = await api<{ url: string }>('/account/checkout', 'POST', { provider });
      redirectCheckout(p.url);
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }
  async logout() {
    try {
      await this.store.logout();
      await this.router.navigateByUrl('/iniciar-sesion');
    } catch (e) {
      this.fail(e);
    }
  }
  date(value: string | null | undefined) {
    return value
      ? new Date(value).toLocaleDateString('es-MX', { dateStyle: 'long' })
      : 'Pendiente de activación';
  }
  canRenew() {
    const end = this.account()?.billing?.paidUntil;
    return !end || new Date(end).getTime() - Date.now() <= 7 * 86400000;
  }
  fail(e: unknown) {
    this.error.set(e instanceof Error ? e.message : 'No se pudo completar la acción.');
  }
  ngOnDestroy() {
    this.timer.destroy();
    this.password = '';
  }
}
