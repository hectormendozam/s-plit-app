import { Component, inject, OnDestroy } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AppStore } from './store';
import { Icon, Toast, Login } from './ui';
import { VisiblePoller } from './polling';

@Component({ selector: 'split-admin', imports: [RouterLink, RouterLinkActive, RouterOutlet, FormsModule, Icon, Toast, Login], template: `
@if(s.loading()){<div class="loading-screen"><img src="/favicon.svg" alt="S-plit"/><span>Preparando tu espacio…</span><span class="loader"></span></div>}
@else if(s.needsLogin()){<s-login/>}
@else if(s.data(); as data){
<div class="workspace">
  <aside class="sidebar">
    <a routerLink="/resumen" class="brand"><img src="/favicon.svg" alt=""/>S-plit<span>®</span></a>
    <div class="restaurant-switch"><div class="restaurant-monogram" [style.background]="data.restaurant.primaryColor">{{data.restaurant.logoText}}</div><div><strong>{{data.restaurant.name}}</strong><span>Mi restaurante</span></div>
      @if(s.demo()){<select [disabled]="s.busy()" aria-label="Cambiar restaurante de demostración" [ngModel]="data.restaurant.slug" (ngModelChange)="switch($event)"><option value="lumbre">Lumbre</option><option value="oliva">Oliva</option></select><s-icon name="down"/>}
    </div>
    <div class="nav-label">ESPACIO DE TRABAJO</div>
    <nav aria-label="Navegación principal">
    @for(item of navigation; track item.path){<a [routerLink]="item.path" routerLinkActive="active"><s-icon [name]="item.icon"/><span>{{item.label}}</span>@if(item.path==='/pedidos' && s.activeOrders().length){<b class="nav-count">{{s.activeOrders().length}}</b>}</a>}
    </nav>
    <div class="sidebar-divider"></div><a class="kitchen-link" routerLink="/cocina"><s-icon name="kitchen"/>Pantalla de cocina<s-icon name="external"/></a><a class="kitchen-link" routerLink="/cuenta"><s-icon name="card"/>Mi cuenta y plan</a>
    <div class="sidebar-bottom"><div class="plan-card"><div><span class="small-spark">✳</span><strong>El siguiente buen servicio</strong></div><p>Todo listo para hacer que cada mesa cuente.</p><button (click)="help=true">Conoce tu espacio <s-icon name="arrow"/></button></div>
    <button class="help-link" (click)="help=true"><s-icon name="help"/>Centro de ayuda</button>
    <div class="account"><div class="avatar">AR</div><div><strong>{{data.staff.name}}</strong><span>{{data.staff.role==='ADMIN'?'Administrador':'Cocina'}}</span></div><button class="icon-button" aria-label="Cerrar sesión" (click)="logout()"><s-icon name="logout"/></button></div></div>
  </aside>
  <div class="workspace-body"><header class="topbar"><span class="workspace-label">Mi restaurante <span>/</span> <strong>{{data.restaurant.name}}</strong></span><div class="topbar-actions"><span class="live-status" [class.offline]="!s.online()"><i></i>{{s.online()?'Todo conectado':'Sin conexión'}}</span><span class="topbar-divider"></span><a class="button secondary small" [routerLink]="s.guestUrl().split('?')[0]" [queryParams]="{mesa:firstQr()}" target="_blank">Ver menú digital<s-icon name="external"/></a><button class="notification-button icon-button" aria-label="Ver pedidos pendientes" (click)="notifications=!notifications"><s-icon name="bell"/>@if(s.activeOrders().length){<i></i>}</button></div>
    @if(notifications){<div class="notification-panel"><strong>En movimiento</strong><p>{{s.activeOrders().length}} pedidos en cocina</p>@for(o of s.activeOrders().slice(0,4);track o.id){<a routerLink="/pedidos" (click)="notifications=false"><span>Pedido #{{o.number}} · Mesa {{o.tableNumber}}</span><s-icon name="chevron"/></a>}@empty{<p>Todo al día. Los nuevos pedidos aparecerán aquí.</p>}</div>}
  </header>
  @if(!s.online()){<div class="connection-banner" role="alert">Se perdió la conexión. Los datos pueden estar desactualizados. <button (click)="retry()">Reconectar</button></div>}
  <main class="main-content"><router-outlet/></main><footer class="workspace-footer"><span>Hecho para que tu restaurante fluya.</span><span>@if(data.demo){<i class="demo-dot"></i> Demo · Pagos simulados <span class="footer-separator">/</span>} S-plit © {{year}}</span></footer>
  </div>
</div>
}
@if(help){<div class="modal-backdrop" (click)="help=false"><section class="modal help-modal" role="dialog" aria-modal="true" aria-label="Guía de S-plit" (click)="$event.stopPropagation()"><button class="icon-button modal-close" aria-label="Cerrar guía" (click)="help=false"><s-icon name="close"/></button><div class="eyebrow">BIENVENIDO A S-PLIT</div><h2>Un buen servicio empieza aquí.</h2><div class="help-step"><b>01</b><div><strong>Haz tuyo el menú</strong><p>Actualiza los productos y elige los colores de tu restaurante en Personalización.</p></div></div><div class="help-step"><b>02</b><div><strong>Comparte el QR de cada mesa</strong><p>En Mesas y QR puedes ver y descargar un código. Cada persona abre su propio carrito.</p></div></div><div class="help-step"><b>03</b><div><strong>De la mesa a la cocina</strong><p>El pedido llega a cocina cuando se confirma el pago. Avanza de Nuevo a Preparando, Listo y Entregado.</p></div></div><div class="demo-note">Este prototipo usa pagos de demostración. No solicita datos bancarios ni realiza cargos.</div><button class="button primary wide" (click)="help=false">Todo claro<s-icon name="check"/></button></section></div>}
<s-toast/>` })
export class Admin implements OnDestroy {
  s = inject(AppStore); help=false; notifications=false; year=new Date().getFullYear();
  navigation=[{path:'/resumen',label:'Resumen',icon:'grid'},{path:'/pedidos',label:'Pedidos',icon:'orders'},{path:'/catalogo',label:'Menú',icon:'menu'},{path:'/mesas',label:'Mesas y QR',icon:'table'},{path:'/personalizacion',label:'Personalización',icon:'palette'}];
  timer=new VisiblePoller(()=>this.s.refresh(),15000,()=>Boolean(this.s.data()&&!this.s.needsLogin()));
  constructor(){void this.s.initialize();}
  firstQr(){return this.s.data()?.tables.find(t=>t.active)?.qrToken ?? '';}
  switch(slug:string){void this.s.action(()=>this.s.switchRestaurant(slug),'Cambiaste de restaurante.');}
  logout(){void this.s.action(()=>this.s.logout());}
  retry(){void this.s.action(()=>this.s.refresh(),'Conexión restablecida.');}
  ngOnDestroy(){this.timer.destroy();}
}
