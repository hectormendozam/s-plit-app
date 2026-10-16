import { Component, inject, signal, OnDestroy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { AppStore, api } from './store';
import { Icon, Login, Toast } from './ui';
import { Order, elapsed, nextState, nextLabel } from './models';
import { VisiblePoller } from './polling';

@Component({ selector:'split-kitchen', imports:[RouterLink,DecimalPipe,Icon,Login,Toast], template:`
@if(s.loading()){<div class="loading-screen"><img src="/favicon.svg" alt="S-plit"/>Preparando cocina…</div>}
@else if(s.needsLogin()){<s-login/>}
@else if(s.data();as data){<div class="kitchen-screen"><header class="kitchen-header"><a class="brand" routerLink="/cuenta"><img src="/favicon.svg" alt=""/>S-plit</a><span class="kitchen-separator"></span><div><strong>{{data.restaurant.name}}</strong><span>Pantalla de cocina</span></div><div class="kitchen-header-right"><span class="live-status" [class.offline]="!s.online()"><i></i>{{s.online()?'Conectado':'Sin conexión'}}</span><span class="kitchen-clock">{{clock()}}</span>@if(data.staff.role==='ADMIN'){<a class="button secondary small" routerLink="/resumen"><s-icon name="back"/>Administración</a>}<button class="icon-button" aria-label="Cerrar sesión" (click)="logout()"><s-icon name="logout"/></button></div></header>
<main class="kitchen-main"><div class="page-heading"><div><div class="eyebrow">BUEN EQUIPO. BUEN SERVICIO.</div><h1>Manos a la cocina<span class="heading-dot">.</span></h1><p>Cada pedido pagado, listo para convertirse en un buen momento.</p></div><div class="kitchen-controls"><button class="button secondary" [class.selected-button]="sound()" (click)="toggleSound()"><s-icon name="bell"/>{{sound()?'Sonido activado':'Activar sonido'}}</button><button class="button secondary" (click)="refresh()" [disabled]="s.busy()"><s-icon name="refresh"/>Actualizar</button></div></div>
@if(!s.online()){<div class="connection-banner" role="alert">Sin conexión. Las acciones están pausadas hasta recuperar el servicio.</div>}
<div class="kitchen-summary"><span><strong>{{s.activeOrders().length}}</strong> pedidos en movimiento</span><span><s-icon name="clock"/>Actualización cada 5 segundos</span><span class="demo-pill">{{data.demo?'Demostración · Sin cargos reales':'Servicio en vivo'}}</span></div>
<div class="kitchen-board">@for(column of columns;track column.status){<section class="kitchen-column" [attr.data-column]="column.status"><div class="column-heading"><div><i></i><h2>{{column.label}}</h2><span>{{inColumn(column.status).length}}</span></div><s-icon [name]="column.icon"/></div><p class="column-description">{{column.description}}</p><div class="column-orders">@for(o of inColumn(column.status);track o.id){<article class="kitchen-order"><div class="kitchen-order-top"><strong>Mesa {{o.tableNumber | number:'2.0-0'}}</strong><span class="order-timer" [class.late]="elapsed(o.createdAt)>15"><s-icon name="clock"/>{{elapsed(o.createdAt)}} min</span></div><div class="kitchen-order-sub"><span>#{{o.number}} <span>·</span> {{o.guestName}}</span><span class="paid-check"><s-icon name="check"/>Pagado</span></div><div class="kitchen-items">@for(i of o.items;track i.productId){<div><b>{{i.quantity}}</b><strong>{{i.name}}</strong></div>}</div>@if(o.notes){<div class="kitchen-note"><s-icon name="orders"/>{{o.notes}}</div>}<button class="button wide" [class.primary]="column.status==='SENT_TO_BAR'" [class.kitchen-action]="column.status!=='SENT_TO_BAR'" [disabled]="s.busy()||!s.online()" (click)="advance(o)">{{nextLabel(o.status)}}<s-icon [name]="column.status==='READY'?'check':'arrow'"/></button></article>}@empty{<div class="kitchen-empty"><div><s-icon [name]="column.icon"/></div><strong>{{column.empty}}</strong><p>{{column.emptySub}}</p></div>}</div></section>}</div>
<button class="history-toggle" (click)="history=!history"><s-icon name="check"/>{{completed().length}} pedidos entregados hoy<s-icon name="down"/></button>@if(history){<div class="kitchen-history">@for(o of completed();track o.id){<div><strong>#{{o.number}}</strong><span>Mesa {{o.tableNumber}} · {{o.guestName}}</span><span class="status" data-status="COMPLETED">Entregado</span></div>}@empty{<p>Las entregas completadas aparecerán aquí.</p>}</div>}
</main><footer class="kitchen-footer"><span>S-plit · Del pedido al buen momento.</span><span>Los pedidos pendientes de pago no se envían a cocina.</span></footer></div>}
<s-toast/>` })
export class Kitchen implements OnDestroy {
  s=inject(AppStore); elapsed=elapsed;nextLabel=nextLabel;clock=signal('');sound=signal(false);history=false;
  private known=new Set<string>();private audio?:AudioContext;private running=false;
  columns=[{status:'SENT_TO_BAR',label:'Nuevos',icon:'orders',description:'Recién llegados, listos para empezar.',empty:'Todo al día',emptySub:'El próximo antojo llegará aquí.'},{status:'PREPARING',label:'Preparando',icon:'kitchen',description:'Aquí es donde pasa lo bueno.',empty:'La cocina está lista',emptySub:'Comienza un pedido para verlo aquí.'},{status:'READY',label:'Listos',icon:'check',description:'El último paso: una buena entrega.',empty:'Sin entregas pendientes',emptySub:'Los pedidos terminados aparecerán aquí.'}];
  constructor(){void this.s.initialize().then(()=>{this.known=new Set(this.s.orders().map(o=>o.id));});this.tick();}
  timer=new VisiblePoller(async()=>{this.tick();await this.poll();},5000);
  tick(){this.clock.set(new Intl.DateTimeFormat('es-MX',{hour:'2-digit',minute:'2-digit'}).format(new Date()));}
  inColumn(status:string){return this.s.orders().filter(o=>o.status===status).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));}
  completed(){return this.s.todayOrders().filter(o=>o.status==='COMPLETED');}
  async poll(){if(this.running||!this.s.data()||this.s.needsLogin())return;this.running=true;try{await this.s.refresh();const incoming=this.s.orders().some(o=>o.status==='SENT_TO_BAR'&&!this.known.has(o.id));if(incoming&&this.sound())this.beep();this.known=new Set(this.s.orders().map(o=>o.id));}finally{this.running=false;}}
  toggleSound(){this.sound.update(v=>!v);if(this.sound()){this.audio??=new AudioContext();void this.audio.resume();this.beep();}}
  beep(){if(!this.audio)return;const o=this.audio.createOscillator(),g=this.audio.createGain();o.connect(g);g.connect(this.audio.destination);o.frequency.value=660;g.gain.setValueAtTime(.09,this.audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,this.audio.currentTime+.45);o.start();o.stop(this.audio.currentTime+.45);}
  advance(o:Order){void this.s.action(async()=>{await api('/staff/orders/'+o.id+'/status','POST',{status:nextState(o.status)});await this.s.refresh();},'Pedido #'+o.number+' actualizado.');}
  refresh(){void this.s.action(()=>this.s.refresh(),'Cocina actualizada.');}
  logout(){void this.s.action(()=>this.s.logout());}
  ngOnDestroy(){this.timer.destroy();void this.audio?.close();}
}
