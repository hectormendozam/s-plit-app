import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, Routes, withInMemoryScrolling } from '@angular/router';
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { presentationMode, transport } from './app/transport';
import { accountGuard } from './app/auth';

const routes: Routes = [
  ...[['','home'],['servicios','servicios'],['precios','precios'],['nosotros','nosotros'],['cookies','cookies'],['privacidad','privacidad'],['terminos','terminos']].map(([path,page])=>({path,pathMatch:'full' as const,data:{page},loadComponent:()=>import('./app/marketing').then(m=>m.Marketing)})),
  ...[['iniciar-sesion','login'],['registro','signup'],['demo','demo']].map(([path,mode])=>({path,data:{mode},loadComponent:()=>import('./app/account').then(m=>m.AccountPage)})),
  {path:'cuenta',canActivate:[accountGuard],data:{mode:'account'},loadComponent:()=>import('./app/account').then(m=>m.AccountPage)},
  { path: 'menu/:slug', loadComponent: () => import('./app/guest').then(m => m.Guest) },
  { path: 'cocina', canActivate:[accountGuard],data:{workspace:true},loadComponent: () => import('./app/kitchen').then(m => m.Kitchen) },
  { path: '', loadComponent: () => import('./app/admin').then(m => m.Admin), children: [
    ...['resumen','pedidos','catalogo','mesas','personalizacion'].map(section=>({path:section,canActivate:[accountGuard],data:{section,workspace:true,admin:true},loadComponent:()=>import('./app/admin-page').then(m=>m.AdminPage)}))
  ] },
  {path:'**',redirectTo:''}
];
@Component({ selector: 'app-root', imports: [RouterOutlet], template: `
  @if(presentation){<aside class="presentation-bar" aria-label="Modo presentación"><span><strong>Presentación S-plit</strong><span class="presentation-detail"> · Datos ficticios · Cambios solo en este navegador</span></span><button (click)="reset()">Restablecer demo</button></aside>}
  <router-outlet />`, styles: `
  .presentation-bar{position:relative;min-height:42px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 20px;background:#26352d;color:#fff;font:12px 'DM Sans',sans-serif}
  .presentation-bar button{border:1px solid #ffffff65;border-radius:6px;background:transparent;color:#fff;padding:7px 10px;cursor:pointer;font:inherit;white-space:nowrap}
  @media(max-width:600px){.presentation-detail{display:none}.presentation-bar{padding:8px 12px}}
` })
class App {
  presentation=presentationMode;
  constructor(){if(this.presentation)document.body.classList.add('presentation-mode');}
  async reset(){await transport('/api/presentation/reset',{method:'POST'});location.reload();}
}
bootstrapApplication(App, { providers: [provideRouter(routes,withInMemoryScrolling({scrollPositionRestoration:'enabled'}))] }).catch(console.error);
