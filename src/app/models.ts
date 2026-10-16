export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  taglineEn?: string;
  primaryColor: string;
  backgroundColor: string;
  logoText: string;
  acceptingOrders: boolean;
}
export interface Product {
  id: string;
  name: string;
  description: string;
  category: string;
  nameEn?: string;
  descriptionEn?: string;
  categoryEn?: string;
  price: number;
  image: string;
  available: boolean;
  featured: boolean;
}
export interface DiningTable {
  id: string;
  number: number;
  seats: number;
  qrToken: string;
  active: boolean;
  activeOrders: number;
}
export interface OrderItem {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
}
export interface Order {
  id: string;
  number: number;
  guestName: string;
  notes: string;
  status: string;
  paymentStatus: string;
  subtotal: number;
  tip: number;
  total: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
  tableNumber: number;
  items: OrderItem[];
}
export interface Staff {
  id: string;
  tenantId: string;
  name: string;
  role: string;
  slug: string;
}
export interface Summary {
  orders: number;
  paidOrders: number;
  activeOrders: number;
  revenue: number;
  average: number;
  popular: { name: string; quantity: number; total: number; image: string }[];
  hourly: { hour: string; value: number }[];
  timezone: string;
}
export interface OrderPage {
  items: Order[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}
export interface StaffData {
  restaurant: Restaurant;
  products: Product[];
  tables: DiningTable[];
  orders: Order[];
  staff: Staff;
  demo: boolean;
  summary?: Summary;
  pagination?: { total: number; hasMore: boolean };
}
export interface MenuData {
  restaurant: Restaurant;
  products: Product[];
  table: DiningTable | null;
  demo: boolean;
}
export const money = (cents: number) =>
  new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
export const statusName = (status: string) =>
  ({
    PAYMENT_PENDING: 'Por pagar',
    SENT_TO_BAR: 'Nuevo',
    PREPARING: 'En preparación',
    READY: 'Listo para entregar',
    COMPLETED: 'Entregado',
    CANCELLED: 'Cancelado',
  })[status] ?? status;
export const elapsed = (date: string) =>
  Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
export const nextState = (status: string) =>
  ({ SENT_TO_BAR: 'PREPARING', PREPARING: 'READY', READY: 'COMPLETED' })[status] ?? '';
export const nextLabel = (status: string) =>
  ({ SENT_TO_BAR: 'Comenzar preparación', PREPARING: 'Marcar como listo', READY: 'Confirmar entrega' })[
    status
  ] ?? '';
export const photo = (key: string) => '/images/' + key + '.webp';
