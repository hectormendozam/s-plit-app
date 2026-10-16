import { Component, input, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppStore } from './store';

const paths: Record<string, string> = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  orders: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3 M9 7h6 M9 11h6 M9 15h3',
  menu: 'M4 3v7a3 3 0 0 0 6 0V3 M7 3v18 M18 3c-3 3-3 7 0 8h2 M20 3v18',
  table: 'M3 5h18v10H3z M6 15v5 M18 15v5 M9 9h6',
  palette: 'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-4 2 2 0 0 1 1-4h3a3 3 0 0 0 3-3c0-4-4-7-9-7 M7 9h.01 M10 6h.01 M15 6h.01 M6 13h.01',
  kitchen: 'M6 13a4 4 0 0 1-2-7 5 5 0 0 1 8-2 5 5 0 0 1 8 2 4 4 0 0 1-2 7v7H6v-7 M6 16h12',
  arrow: 'M5 12h14 M14 7l5 5-5 5',
  external: 'M14 3h7v7 M21 3l-11 11 M10 3H4a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-6',
  chevron: 'm8 5 7 7-7 7',
  down: 'm6 9 6 6 6-6',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  clock: 'M12 8v5l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  check: 'm5 12 4 4L19 6',
  search: 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  close: 'm6 6 12 12 M6 18 18 6',
  money: 'M12 2v20 M17 5H9a4 4 0 0 0 0 8h6a3 3 0 0 1 0 6H6',
  trend: 'm3 17 6-6 4 4 8-10 M15 5h6v6',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M18 8a3 3 0 0 1 0 6 M22 21v-2a4 4 0 0 0-3-4',
  bag: 'M4 7h16l1 14H3L4 7 M8 8V6a4 4 0 0 1 8 0v2',
  leaf: 'M20 3C8 1 2 8 5 15s15 6 15-12 M4 21l11-12',
  flame: 'M12 2c0 7-7 7-7 13a7 7 0 0 0 14 0c0-3-2-5-3-7-1 4-2 4-2 4 0-5-2-10-2-10',
  qr: 'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h2v2h-2z M21 14v7h-7 M12 3v2 M12 11v3 M3 12h4',
  edit: 'm16 3 5 5 M4 16 17 3a2 2 0 0 1 4 4L8 20l-5 1 1-5',
  download: 'M12 3v12 m-5-5 5 5 5-5 M3 16v5h18v-5',
  help: 'M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3 M12 17h.01 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  logout: 'M9 3H4v18h5 M10 12h11 m-5-5 5 5-5 5',
  refresh: 'M20 7V3l-3 3A8 8 0 1 0 4 17 M4 17v4l3-3a8 8 0 0 0 13-11',
  wifi: 'M2 8a16 16 0 0 1 20 0 M5 12a11 11 0 0 1 14 0 M8 16a6 6 0 0 1 8 0 M12 20h.01',
  card: 'M3 5h18v14H3z M3 9h18 M7 15h3',
  back: 'M19 12H5 m5-5-5 5 5 5',
  heart: 'M20 4a5 5 0 0 0-8 2 5 5 0 0 0-8-2c-5 5 8 16 8 16S25 9 20 4',
  calendar: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 11h16',
  pause: 'M8 4v16 M16 4v16'
};
@Component({ selector: 's-icon', template: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path [attr.d]="paths[name()] || paths[\'grid\']"/></svg>', styles: [':host{display:inline-flex;width:20px;height:20px;flex-shrink:0}svg{width:100%;height:100%}'] })
export class Icon { name = input('grid'); paths = paths; }
@Component({ selector: 's-toast', imports: [Icon], template: '@if(s.message()){<div class="toast" [class.error]="s.messageError()" role="status"><s-icon [name]="s.messageError() ? \'help\' : \'check\'"/>{{s.message()}}<button class="icon-button" aria-label="Cerrar mensaje" (click)="s.message.set(\'\')"><s-icon name="close"/></button></div>}' })
export class Toast { s = inject(AppStore); }
@Component({ selector: 's-login', imports: [FormsModule, Icon], template: `
  <div class="login-screen"><div class="login-card"><a class="brand" href="/"><img src="/favicon.svg" alt=""/>S-plit<span>®</span></a>
  <div class="eyebrow">EL RITMO DE TU RESTAURANTE</div><h1>Qué bueno verte.</h1><p class="muted">Entra para poner todo en su lugar.</p>
  <form (ngSubmit)="s.login(slug,email,password)"><label>Restaurante<input name="slug" [(ngModel)]="slug" required placeholder="lumbre" autocomplete="organization"/></label><label>Correo electrónico<input type="email" name="email" [(ngModel)]="email" required autocomplete="username"/></label><label>Contraseña<input type="password" name="password" [(ngModel)]="password" required autocomplete="current-password"/></label><button class="button primary wide" [disabled]="s.busy()">{{s.busy()?'Entrando…':'Entrar a mi restaurante'}}<s-icon name="arrow"/></button></form>
  @if(s.demo()){<div class="demo-note">Entorno de demostración · No se realizan cargos.</div><button class="button secondary wide" (click)="demoLogin()" [disabled]="s.busy()">Explorar restaurante de ejemplo</button>}
  @if(!s.online()){<p class="error-text">No pudimos conectar con el servidor. Comprueba que la API esté encendida.</p>}
  </div><p class="login-footer">Menos pendientes. Más buenos momentos.</p></div>` })
export class Login { s = inject(AppStore); slug = 'lumbre'; email = ''; password = ''; demoLogin() { void this.s.action(() => this.s.switchRestaurant(this.slug)); } }
