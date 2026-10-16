import { Component, inject, signal, computed, effect } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { AppStore, api } from './store';
import { Icon } from './ui';
import {
  DiningTable,
  Product,
  Restaurant,
  Order,
  OrderPage,
  money,
  statusName,
  elapsed,
  nextState,
  nextLabel,
  photo,
} from './models';
import { csvCell } from './csv';

@Component({
  selector: 'split-admin-page',
  imports: [FormsModule, RouterLink, Icon, DecimalPipe],
  templateUrl: './admin-page.html',
})
export class AdminPage {
  s = inject(AppStore);
  route = inject(ActivatedRoute);
  section = signal('resumen');
  money = money;
  statusName = statusName;
  elapsed = elapsed;
  nextLabel = nextLabel;
  nextState = nextState;
  photo = photo;
  search = signal('');
  category = signal('Todos');
  filter = signal('Todos');
  selected = signal<Order | null>(null);
  refundConfirm = false;
  page = signal(1);
  history = signal<OrderPage | null>(null);
  historyLoading = signal(false);
  private historyKey = '';
  private historyRequest = 0;
  editing = signal<Partial<Product> | null>(null);
  productPrice = 0;
  tableForm = signal<Partial<DiningTable> | null>(null);
  qrTable = signal<DiningTable | null>(null);
  qrImage = signal('');
  qrUrl = signal('');
  publicBase = localStorage.getItem('split.publicBase') || location.origin;
  theme: Restaurant | null = null;
  private themeTenant = '';
  date = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(),
  );
  paid = computed(() => this.s.paidToday());
  revenue = computed(() => this.s.data()?.summary?.revenue ?? this.paid().reduce((n, o) => n + o.total, 0));
  paidCount = computed(() => this.s.data()?.summary?.paidOrders ?? this.paid().length);
  activeCount = computed(() => this.s.data()?.summary?.activeOrders ?? this.s.activeOrders().length);
  todayCount = computed(() => this.s.data()?.summary?.orders ?? this.s.todayOrders().length);
  occupied = computed(() => this.s.data()?.tables.filter((t) => t.activeOrders > 0).length ?? 0);
  average = computed(
    () =>
      this.s.data()?.summary?.average ??
      (this.paid().length ? Math.round(this.revenue() / this.paid().length) : 0),
  );
  categories = computed(() => ['Todos', ...new Set(this.s.data()?.products.map((p) => p.category) ?? [])]);
  products = computed(() =>
    (this.s.data()?.products ?? []).filter(
      (p) =>
        (this.category() === 'Todos' || p.category === this.category()) &&
        (p.name + ' ' + p.description).toLocaleLowerCase().includes(this.search().toLocaleLowerCase()),
    ),
  );
  filteredOrders = computed(() => this.history()?.items ?? []);
  popular = computed(() => {
    const summary = this.s.data()?.summary;
    if (summary) return summary.popular;
    const totals = new Map<string, { name: string; quantity: number; total: number; image: string }>();
    for (const o of this.paid())
      for (const i of o.items) {
        const p = totals.get(i.productId) ?? {
          name: i.name,
          quantity: 0,
          total: 0,
          image: this.s.data()?.products.find((p) => p.id === i.productId)?.image ?? 'tacos',
        };
        p.quantity += i.quantity;
        p.total += i.unitPrice * i.quantity;
        totals.set(i.productId, p);
      }
    return [...totals.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 3);
  });
  chart = computed(() => {
    const now = new Date();
    now.setMinutes(0, 0, 0);
    const summary = this.s.data()?.summary;
    const points = Array.from({ length: 7 }, (_, i) => {
      const start = now.getTime() - (6 - i) * 3600000;
      return {
        label: new Date(start).getHours().toString().padStart(2, '0') + ':00',
        value: summary
          ? (summary.hourly.find((p) => new Date(p.hour).getTime() === start)?.value ?? 0)
          : this.s
              .orders()
              .filter(
                (o) =>
                  o.paymentStatus === 'PAID' &&
                  new Date(o.createdAt).getTime() >= start &&
                  new Date(o.createdAt).getTime() < start + 3600000,
              )
              .reduce((n, o) => n + o.total, 0),
      };
    });
    const max = Math.max(...points.map((p) => p.value), 10000);
    return points.map((p, i) => ({ ...p, x: 35 + i * 80, y: 140 - (p.value / max) * 110 }));
  });
  line = computed(() =>
    this.chart()
      .map((p, i) => (i ? 'L' : 'M') + p.x + ',' + p.y)
      .join(' '),
  );
  area = computed(() => this.line() + ' L515,150 L35,150 Z');
  constructor() {
    this.route.data.subscribe((p) => {
      this.section.set(p['section'] || 'resumen');
      this.search.set('');
      this.category.set('Todos');
      this.filter.set('Todos');
    });
    effect(() => {
      const r = this.s.restaurant();
      if (r && r.id !== this.themeTenant) {
        this.theme = { ...r };
        this.themeTenant = r.id;
        this.selected.set(null);
        this.editing.set(null);
        this.qrTable.set(null);
      }
    });
    effect((onCleanup) => {
      if (this.section() !== 'pedidos') return;
      const tenant = this.s.restaurant()?.id;
      if (!tenant) return;
      const search = this.search(),
        filter = this.filter(),
        key = tenant + '|' + search + '|' + filter;
      if (key !== this.historyKey) {
        this.historyKey = key;
        this.page.set(1);
        this.history.set(null);
      }
      const page = this.page(),
        request = ++this.historyRequest;
      const timer = setTimeout(() => {
        void this.loadHistory(page, search, filter, request);
      }, 200);
      onCleanup(() => clearTimeout(timer));
    });
  }
  async loadHistory(page: number, search: string, filter: string, request: number) {
    this.historyLoading.set(true);
    try {
      const status = (
        {
          Todos: 'ALL',
          Activos: 'ACTIVE',
          Entregados: 'COMPLETED',
          'Por pagar': 'PAYMENT_PENDING',
          Cancelados: 'CANCELLED',
        } as Record<string, string>
      )[filter];
      const result = await api<OrderPage>(
        '/staff/orders?' + new URLSearchParams({ page: String(page), limit: '50', search, status }),
      );
      if (request === this.historyRequest) this.history.set(result);
    } catch (e) {
      if (request === this.historyRequest) this.s.notifyError(e);
    } finally {
      if (request === this.historyRequest) this.historyLoading.set(false);
    }
  }
  async advance(o: Order) {
    await this.s.action(async () => {
      this.selected.set(
        await api<Order>('/staff/orders/' + o.id + '/status', 'POST', { status: nextState(o.status) }),
      );
      await this.s.refresh();
    }, 'Pedido actualizado.');
  }
  async refund(o: Order) {
    if (
      await this.s.action(async () => {
        await api('/staff/orders/' + o.id + '/refund', 'POST', {});
        await this.s.refresh();
      }, 'Reembolso de demostración registrado.')
    ) {
      this.selected.set(null);
      this.refundConfirm = false;
    }
  }
  editProduct(p?: Product) {
    this.productPrice = p ? p.price / 100 : 0;
    this.editing.set(
      p
        ? { ...p }
        : {
            name: '',
            description: '',
            category: 'Platos fuertes',
            image: 'tacos',
            available: true,
            featured: false,
          },
    );
  }
  async saveProduct() {
    const p = this.editing();
    if (!p) return;
    if (
      await this.s.action(async () => {
        await api('/staff/products' + (p.id ? '/' + p.id : ''), p.id ? 'PUT' : 'POST', {
          name: p.name,
          description: p.description,
          category: p.category,
          nameEn: p.nameEn,
          descriptionEn: p.descriptionEn,
          categoryEn: p.categoryEn,
          price: Math.round(this.productPrice * 100),
          image: p.image,
          available: p.available,
          featured: p.featured,
        });
        await this.s.refresh();
      }, 'Producto guardado.')
    )
      this.editing.set(null);
  }
  toggleProduct(p: Product) {
    void this.s.action(
      async () => {
        await api('/staff/products/' + p.id, 'PUT', {
          name: p.name,
          description: p.description,
          category: p.category,
          nameEn: p.nameEn,
          descriptionEn: p.descriptionEn,
          categoryEn: p.categoryEn,
          price: p.price,
          image: p.image,
          available: !p.available,
          featured: p.featured,
        });
        await this.s.refresh();
      },
      p.available ? 'Producto marcado como agotado.' : 'Producto disponible.',
    );
  }
  async saveTheme() {
    const theme = this.theme;
    if (!theme) return;
    if (
      await this.s.action(async () => {
        await api('/staff/theme', 'PUT', {
          name: theme.name,
          tagline: theme.tagline,
          primaryColor: theme.primaryColor,
          backgroundColor: theme.backgroundColor,
          logoText: theme.logoText,
          acceptingOrders: theme.acceptingOrders,
        });
        await this.s.refresh();
      }, 'La nueva apariencia ya está en tu menú.')
    )
      this.theme = { ...this.s.restaurant()! };
  }
  resetTheme() {
    this.theme = { ...this.s.restaurant()! };
  }
  async saveTable() {
    const t = this.tableForm();
    if (!t) return;
    if (
      await this.s.action(async () => {
        await api('/staff/tables' + (t.id ? '/' + t.id : ''), t.id ? 'PUT' : 'POST', {
          number: t.number,
          seats: t.seats,
          active: t.active,
        });
        await this.s.refresh();
      }, 'Mesa guardada.')
    )
      this.tableForm.set(null);
  }
  editTable(t: DiningTable) {
    this.tableForm.set({ ...t });
  }
  newTable() {
    this.tableForm.set({
      number: Math.max(0, ...(this.s.data()?.tables.map((t) => t.number) ?? [])) + 1,
      seats: 4,
      active: true,
    });
  }
  async showQr(t: DiningTable) {
    this.qrTable.set(t);
    this.qrImage.set('');
    await this.generateQr();
  }
  async generateQr() {
    try {
      const base = new URL(this.publicBase);
      if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password)
        throw new Error('Usa una dirección web http o https sin credenciales.');
      if (!this.s.demo() && base.origin !== location.origin)
        throw new Error('En operación, los QR deben apuntar al dominio de esta aplicación.');
      const table = this.qrTable();
      if (!table) return;
      const url = base.origin + '/menu/' + this.s.restaurant()!.slug + '?mesa=' + table.qrToken;
      this.qrUrl.set(url);
      localStorage.setItem('split.publicBase', base.origin);
      const qr = await import('qrcode');
      this.qrImage.set(
        await qr.toDataURL(url, {
          width: 600,
          margin: 2,
          color: { dark: '#252a25', light: '#ffffff' },
          errorCorrectionLevel: 'M',
        }),
      );
    } catch (e) {
      this.s.notifyError(e);
    }
  }
  async copyQr() {
    try {
      await navigator.clipboard.writeText(this.qrUrl());
      this.s.notify('Enlace copiado.');
    } catch {
      this.s.notify('Puedes copiar la dirección del campo del enlace.', true);
    }
  }
  time(date: string) {
    return new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit' }).format(new Date(date));
  }
  downloadOrders() {
    const lines = [
      ['Pedido', 'Mesa', 'Comensal', 'Estado', 'Pago', 'Total MXN', 'Fecha'],
      ...this.filteredOrders().map((o) => [
        o.number,
        o.tableNumber,
        o.guestName,
        statusName(o.status),
        o.paymentStatus,
        (o.total / 100).toFixed(2),
        o.createdAt,
      ]),
    ];
    const csv = '\uFEFF' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 's-plit-pedidos.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
}
