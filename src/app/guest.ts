import { Component, inject, signal, computed, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Icon } from './ui';
import { api, ApiFailure } from './store';
import { MenuData, Product, Order, photo, money, statusName } from './models';
import { redirectCheckout } from './auth';
import { VisiblePoller } from './polling';

type Language = 'es' | 'en';
const copy: Record<Language, Record<string, string>> = {
  es: {
    table: 'Mesa',
    menuView: 'Vista del menú',
    search: '¿Qué se te antoja?',
    searchLabel: 'Buscar en el menú',
    favourites: 'De los favoritos',
    soldOut: 'Por ahora, agotado',
    emptyTitle: 'No encontramos ese antojo.',
    emptyText: 'Prueba con otra palabra o categoría.',
    added: 'añadido a tu pedido',
  },
  en: {
    table: 'Table',
    menuView: 'Menu view',
    search: 'What are you in the mood for?',
    searchLabel: 'Search the menu',
    favourites: 'Guest favourites',
    soldOut: 'Sold out for now',
    emptyTitle: 'We could not find that craving.',
    emptyText: 'Try another word or category.',
    added: 'added to your order',
  },
};

export function contrastColor(hex: string): string {
  const c = hex
    .replace('#', '')
    .match(/.{2}/g)
    ?.map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) ?? [1, 1, 1];
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.179 ? '#20251f' : '#ffffff';
}
// getRandomValues also works on local-network HTTP previews, where randomUUID is unavailable.
export function requestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
@Component({ selector: 'split-guest', imports: [FormsModule, Icon], templateUrl: './guest.html' })
export class Guest implements OnDestroy {
  route = inject(ActivatedRoute);
  slug = this.route.snapshot.paramMap.get('slug')!;
  qr = this.route.snapshot.queryParamMap.get('mesa') || '';
  key = 'split.guest.' + this.slug + '.' + this.qr;
  token = sessionStorage.getItem(this.key + '.token') || '';
  data = signal<MenuData | null>(null);
  loading = signal(true);
  error = signal('');
  online = signal(true);
  busy = signal(false);
  tab = signal('menu');
  language = signal<Language>('es');
  category = signal('Para ti');
  search = signal('');
  cartOpen = signal(false);
  detail = signal<Product | null>(null);
  quantity = 1;
  orders = signal<Order[]>([]);
  pending = signal<Order | null>(null);
  cart = signal<Record<string, number>>({});
  guestName = '';
  notes = '';
  tip = signal(0);
  notice = signal('');
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private polling = false;
  money = money;
  photo = photo;
  statusName = statusName;
  contrast = contrastColor;
  providers = signal<string[]>([]);
  categories = computed(() => ['Para ti', ...new Set(this.data()?.products.map((p) => p.category) ?? [])]);
  filtered = computed(() =>
    (this.data()?.products ?? []).filter(
      (p) =>
        (this.category() === 'Para ti' || p.category === this.category()) &&
        (this.nameFor(p) + ' ' + this.descriptionFor(p) + ' ' + this.categoryFor(p))
          .toLocaleLowerCase()
          .includes(this.search().toLocaleLowerCase()),
    ),
  );
  cartItems = computed(() =>
    (this.data()?.products ?? [])
      .filter((p) => this.cart()[p.id] > 0)
      .map((p) => ({ ...p, quantity: this.cart()[p.id] })),
  );
  count = computed(() => Object.values(this.cart()).reduce((n, v) => n + v, 0));
  subtotal = computed(() => this.cartItems().reduce((n, p) => n + p.price * p.quantity, 0));
  tipAmount = computed(() => Math.round((this.subtotal() * this.tip()) / 100));
  total = computed(() => this.subtotal() + this.tipAmount());
  canOrder = computed(() =>
    Boolean(this.data()?.table?.active && this.data()?.restaurant.acceptingOrders && this.online()),
  );
  constructor() {
    try {
      this.cart.set(JSON.parse(sessionStorage.getItem(this.key + '.cart') || '{}'));
      this.guestName = sessionStorage.getItem(this.key + '.name') || '';
      const preferred = sessionStorage.getItem(this.key + '.language');
      if (preferred === 'en' || preferred === 'es') this.language.set(preferred);
    } catch {}
    void this.load();
  }
  setLanguage(language: Language) {
    this.language.set(language);
    sessionStorage.setItem(this.key + '.language', language);
  }
  t(key: string) {
    return copy[this.language()][key] ?? key;
  }
  nameFor(p: Product) {
    return this.language() === 'en' ? p.nameEn || p.name : p.name;
  }
  descriptionFor(p: Product) {
    return this.language() === 'en' ? p.descriptionEn || p.description : p.description;
  }
  categoryFor(p: Product) {
    return this.language() === 'en' ? p.categoryEn || this.categoryLabel(p.category) : p.category;
  }
  categoryLabel(category: string) {
    if (this.language() !== 'en') return category;
    return (
      (
        {
          'Para ti': 'For you',
          Favoritos: 'Favourites',
          Entradas: 'Starters',
          'Platos fuertes': 'Mains',
          Bebidas: 'Drinks',
          Postres: 'Desserts',
        } as Record<string, string>
      )[category] ?? category
    );
  }
  tagline(restaurant: MenuData['restaurant']) {
    return this.language() === 'en' ? restaurant.taglineEn || restaurant.tagline : restaurant.tagline;
  }
  private menuRefreshed = 0;
  private methodsRefreshed = 0;
  private ordersRefreshed = 0;
  timer = new VisiblePoller(() => this.poll(), 5000);
  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      await this.loadMenu();
      if (this.qr && this.data()?.table?.active && !this.token) {
        const session = await api<{ token: string }>('/public/' + this.slug + '/session', 'POST', {
          qrToken: this.qr,
        });
        this.token = session.token;
        sessionStorage.setItem(this.key + '.token', this.token);
      }
      if (this.token) await this.loadOrders();
      this.online.set(true);
    } catch (e) {
      this.fail(e);
    } finally {
      this.loading.set(false);
    }
  }
  async loadMenu() {
    if (this.data() && Date.now() - this.menuRefreshed < 30000) return;
    this.data.set(
      await api<MenuData>(
        '/public/' + this.slug + '/menu' + (this.qr ? '?table=' + encodeURIComponent(this.qr) : ''),
      ),
    );
    if (!this.data()?.demo && Date.now() - this.methodsRefreshed >= 60000) {
      const p = await api<{ providers: string[] }>('/public/' + this.slug + '/payment-methods');
      this.providers.set(p.providers);
      this.methodsRefreshed = Date.now();
    }
    this.menuRefreshed = Date.now();
  }
  async loadOrders() {
    const orders = await api<Order[]>('/public/' + this.slug + '/orders', 'GET', undefined, this.token);
    this.orders.set(orders);
    this.ordersRefreshed = Date.now();
    const pendingId = sessionStorage.getItem(this.key + '.paymentOrder');
    if (pendingId && orders.some((o) => o.id === pendingId && o.paymentStatus === 'PAID')) {
      if (sessionStorage.getItem(this.key + '.paymentCart') === JSON.stringify(this.cart())) {
        this.cart.set({});
        this.persist();
        sessionStorage.removeItem(this.key + '.attempt');
      }
      sessionStorage.removeItem(this.key + '.paymentOrder');
      sessionStorage.removeItem(this.key + '.paymentCart');
      this.pending.set(null);
      this.tab.set('orders');
      this.toast('Pago confirmado. Tu pedido ya llegó a cocina.');
    }
    if (this.route.snapshot.queryParamMap.has('pago')) this.tab.set('orders');
  }
  async poll() {
    if (this.polling || this.loading() || !this.data()) return;
    this.polling = true;
    try {
      await this.loadMenu();
      const active = this.orders().some((o) =>
        ['PAYMENT_PENDING', 'SENT_TO_BAR', 'PREPARING', 'READY'].includes(o.status),
      );
      if (this.token && (active || Date.now() - this.ordersRefreshed >= 60000)) await this.loadOrders();
      this.online.set(true);
    } catch (e) {
      this.online.set(false);
      if (e instanceof ApiFailure && e.status === 401)
        this.error.set('Tu sesión de mesa terminó. Escanea de nuevo el QR para comenzar otro pedido.');
      throw e;
    } finally {
      this.polling = false;
    }
  }
  add(p: Product, quantity = 1) {
    if (!p.available || !this.canOrder()) return;
    this.cart.update((c) => ({ ...c, [p.id]: Math.min(20, (c[p.id] || 0) + quantity) }));
    this.persist();
    this.toast(this.nameFor(p) + ' ' + this.t('added'));
  }
  change(id: string, delta: number) {
    this.cart.update((c) => {
      const next = { ...c };
      next[id] = Math.min(20, Math.max(0, (next[id] || 0) + delta));
      if (!next[id]) delete next[id];
      return next;
    });
    this.persist();
  }
  persist() {
    sessionStorage.setItem(this.key + '.cart', JSON.stringify(this.cart()));
  }
  openProduct(p: Product) {
    this.quantity = 1;
    this.detail.set(p);
  }
  toast(message: string) {
    clearTimeout(this.noticeTimer);
    this.notice.set(message);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 3000);
  }
  fail(e: unknown) {
    this.error.set(e instanceof Error ? e.message : 'No pudimos completar la acción.');
    if (e instanceof ApiFailure && e.status === 0) this.online.set(false);
  }
  async checkout() {
    if (this.busy() || !this.count() || !this.canOrder()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const payload = {
        guestName: this.guestName.trim(),
        notes: this.notes,
        tipPercent: this.tip(),
        items: this.cartItems().map((p) => ({ productId: p.id, quantity: p.quantity })),
      };
      if (!payload.guestName) throw new Error('Dinos tu nombre para identificar tu pedido.');
      const serialized = JSON.stringify(payload);
      let attempt: { payload: string; key: string };
      try {
        attempt = JSON.parse(sessionStorage.getItem(this.key + '.attempt') || 'null');
      } catch {
        attempt = null!;
      }
      if (!attempt || attempt.payload !== serialized) {
        attempt = { payload: serialized, key: requestId() };
        sessionStorage.setItem(this.key + '.attempt', JSON.stringify(attempt));
      }
      const order = await api<Order>(
        '/public/' + this.slug + '/orders',
        'POST',
        { ...payload, requestKey: attempt.key },
        this.token,
      );
      sessionStorage.setItem(this.key + '.name', this.guestName);
      sessionStorage.setItem(this.key + '.paymentOrder', order.id);
      sessionStorage.setItem(this.key + '.paymentCart', JSON.stringify(this.cart()));
      this.pending.set(order);
      this.cartOpen.set(false);
      await this.loadOrders();
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }
  async pay(success: boolean) {
    const order = this.pending();
    if (!order || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const paid = await api<Order>(
        '/public/' + this.slug + '/orders/' + order.id + '/demo-payment',
        'POST',
        { success },
        this.token,
      );
      if (paid.paymentStatus === 'PAID') {
        this.pending.set(null);
        this.cart.set({});
        this.persist();
        sessionStorage.removeItem(this.key + '.attempt');
        this.tab.set('orders');
        this.toast('¡Listo! Tu pedido ya llegó a cocina.');
      } else {
        this.pending.set(paid);
        this.error.set('El pago de prueba fue rechazado. Puedes intentarlo otra vez.');
      }
      await this.loadOrders();
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }
  progress(o: Order) {
    return ['SENT_TO_BAR', 'PREPARING', 'READY', 'COMPLETED'].indexOf(o.status);
  }
  async checkoutProvider(provider: string) {
    const o = this.pending();
    if (!o || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const p = await api<{ url: string }>(
        '/public/' + this.slug + '/orders/' + o.id + '/checkout',
        'POST',
        { provider },
        this.token,
      );
      redirectCheckout(p.url);
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }
  async newSession() {
    this.token = '';
    sessionStorage.removeItem(this.key + '.token');
    await this.load();
  }
  ngOnDestroy() {
    this.timer.destroy();
    clearTimeout(this.noticeTimer);
  }
}
