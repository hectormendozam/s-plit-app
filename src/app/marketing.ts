import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { Icon } from './ui';

@Component({selector:'split-cookies',imports:[RouterLink],template:`
@if(open()) {<aside class="cookie-banner" aria-label="Preferencias de cookies"><div><strong>Tu privacidad también tiene un lugar en la mesa.</strong><p>Usamos almacenamiento necesario para tu sesión, carrito y preferencias. No activamos analítica ni publicidad. <a routerLink="/cookies">Consultar política de cookies</a></p></div><div class="cookie-actions"><button class="button secondary" (click)="save()">Solo necesarias</button><button class="button primary" (click)="save()">Aceptar configuración</button></div></aside>}
<button class="cookie-preferences" (click)="open.set(true)">Preferencias de cookies</button>`,styleUrl:'./marketing.css'})
export class CookieBanner {
  open=signal(true);
  constructor(){try{const c=JSON.parse(localStorage.getItem('split.cookies.v1')||'null');this.open.set(!c||c.version!==1||Date.now()-c.savedAt>180*86400000);}catch{}}
  save(){try{localStorage.setItem('split.cookies.v1',JSON.stringify({version:1,necessary:true,analytics:false,advertising:false,savedAt:Date.now()}));}catch{}this.open.set(false);}
}

@Component({selector:'split-marketing',imports:[RouterLink,RouterLinkActive,Icon,CookieBanner],templateUrl:'./marketing.html',styleUrl:'./marketing.css'})
export class Marketing {
  route=inject(ActivatedRoute);page=this.route.snapshot.data['page']||'home';menu=false;
  features=[
    {icon:'qr',number:'01',title:'Cada mesa, una entrada.',text:'Un QR abre tu menú en el celular. Sin descargar una app y con los colores de tu restaurante.'},
    {icon:'card',number:'02',title:'Cada quien paga lo suyo.',text:'Pedidos y pagos individuales. El comensal elige, personaliza su pedido y continúa a un checkout seguro.'},
    {icon:'kitchen',number:'03',title:'Tu cocina, en sintonía.',text:'Los pedidos confirmados llegan a una pantalla pensada para tablet o computadora. De recibido a entregado.'}
  ];
}
