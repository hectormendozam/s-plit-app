import type { DiningTable, MenuData, Order, Product, Restaurant, Staff } from '../app/models';

// This module replaces the HTTP transport only in the presentation build.
// It performs no network requests and never loads data from the local database.
export const presentationMode = true;
const stateKey = 'split.presentation.v1';
const activeStatuses = ['SENT_TO_BAR', 'PREPARING', 'READY'];
type DemoOrder = Order & { guestToken: string; requestKey?: string; requestHash?: string };
type Tenant = { restaurant: Restaurant; products: Product[]; tables: DiningTable[]; orders: DemoOrder[] };
type DemoSession = { slug: string; tableId: string };
type State = { date: string; selected: string | null; role: string; nextNumber: number; tenants: Record<string, Tenant>; sessions: Record<string, DemoSession> };
type CatalogRow = [string, string, string, number, string];
const catalogs: Record<string, CatalogRow[]> = {
  lumbre: [
    ['Tacos de arrachera','Tortilla de maíz, arrachera a la parrilla, guacamole y cebolla encurtida.','Favoritos',18500,'tacos'],
    ['Burger de la casa','Carne a la parrilla, cheddar, cebolla caramelizada y papas crujientes.','Favoritos',22500,'burger'],
    ['Ensalada del huerto','Hojas frescas, aguacate, tomate cherry y vinagreta de limón.','Entradas',14500,'salad'],
    ['Pizza de burrata','Masa artesanal, pomodoro, burrata fresca y albahaca.','Platos fuertes',24500,'pizza'],
    ['Bowl de temporada','Arroz, verduras asadas, aguacate y aderezo de la casa.','Platos fuertes',16500,'bowl'],
    ['Limonada de la casa','Limón recién exprimido, hierbabuena y un toque de jengibre.','Bebidas',6500,'drink'],
    ['Cold brew','Café de especialidad, extracción en frío durante 18 horas.','Bebidas',7500,'coffee'],
    ['Brownie de chocolate','Chocolate oscuro, centro suave y helado de vainilla.','Postres',9500,'dessert']
  ],
  oliva: [
    ['Bowl mediterráneo','Quinoa, hummus, pepino, tomate y hierbas frescas.','Favoritos',17500,'bowl'],
    ['Ensalada Oliva','Mix de hojas, pera, nuez y aderezo de mostaza.','Favoritos',15500,'salad'],
    ['Pizza del jardín','Masa madre, verduras de temporada y mozzarella.','Platos fuertes',21500,'pizza'],
    ['Tacos de hongos','Hongos asados, aguacate y salsa verde en tortilla de maíz.','Platos fuertes',16500,'tacos'],
    ['Té cítrico','Infusión fría, limón amarillo, naranja y romero.','Bebidas',6000,'drink'],
    ['Latte de avena','Espresso de especialidad y leche de avena.','Bebidas',7000,'coffee'],
    ['Pastel de cacao','Cacao intenso, nuez tostada y crema de vainilla.','Postres',10500,'dessert']
  ]
};
function seed(): State {
  const tenants: Record<string,Tenant> = {};
  for (const [slug,rows] of Object.entries(catalogs)) {
    const restaurant: Restaurant = {id:'presentation-'+slug,slug,name:slug==='lumbre'?'Lumbre':'Oliva',tagline:slug==='lumbre'?'Cocina honesta. Buenos momentos.':'Fresco, de temporada y para compartir.',primaryColor:slug==='lumbre'?'#d9633b':'#47745a',backgroundColor:slug==='lumbre'?'#faf7f1':'#f5f7f0',logoText:slug==='lumbre'?'Lu':'Ol',acceptingOrders:true};
    const products=rows.map(([name,description,category,price,image],i)=>({id:slug+'-product-'+i,name,description,category,price,image,available:true,featured:i<2}));
    const tables=Array.from({length:12},(_,i)=>({id:slug+'-table-'+(i+1),number:i+1,seats:i>7?6:4,qrToken:slug+'-mesa-'+(i+1),active:true,activeOrders:0}));
    const names=['Mariana','Carlos','Andrea','Diego','Sofía','Ricardo','Valeria','Pablo','Lucía','Fernanda','Luis','Camila'];
    const orders=names.map((guestName,i):DemoOrder=>{
      const p=products[i%products.length],quantity=i%3===0?2:1,subtotal=p.price*quantity;
      const minutes=i<5?i*3+1:(i-4)*35;
      const now=new Date(),midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
      const createdAt=new Date(Math.max(midnight,Date.now()-minutes*60000)).toISOString();
      return {id:slug+'-order-'+i,number:(slug==='lumbre'?1041:1061)+i,guestName,notes:i===2?'Sin cebolla, por favor.':'',status:i<2?'SENT_TO_BAR':i<4?'PREPARING':i===4?'READY':'COMPLETED',paymentStatus:'PAID',subtotal,tip:0,total:subtotal,currency:'MXN',createdAt,updatedAt:createdAt,tableNumber:tables[i%8].number,items:[{productId:p.id,name:p.name,unitPrice:p.price,quantity}],guestToken:'example-'+i};
    });
    tenants[slug]={restaurant,products,tables,orders};
  }
  return {date:new Date().toDateString(),selected:'lumbre',role:'ADMIN',nextNumber:1101,tenants,sessions:{}};
}
function state():State {
  try { const s=JSON.parse(localStorage.getItem(stateKey)||'null') as State|null; if(s?.date===new Date().toDateString()&&s.tenants.lumbre&&s.tenants.oliva)return s; } catch {}
  const s=seed();save(s);return s;
}
function save(s:State){localStorage.setItem(stateKey,JSON.stringify(s));}
function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});}
function fail(message:string,status=400){return reply({message},status);}
function visibleOrder(o:DemoOrder):Order { const {guestToken,requestKey,requestHash,...order}=o;return order; }
function staff(s:State,t:Tenant):Staff {return {id:'presentation-staff',tenantId:t.restaurant.id,slug:t.restaurant.slug,name:s.role==='ADMIN'?'Alex Rivera':'Equipo de cocina',role:s.role};}
function perform(input:RequestInfo|URL,init?:RequestInit):Response {
  const url=new URL(input instanceof Request?input.url:String(input),location.origin);
  if(url.origin!==location.origin||!url.pathname.startsWith('/api/'))return fail('La presentación no utiliza servicios externos.',403);
  const path=url.pathname.slice(4),method=init?.method||'GET',headers=new Headers(init?.headers);
  const body=(typeof init?.body==='string'?JSON.parse(init.body):{}) as Record<string,unknown>;
  if(path==='/presentation/reset'&&method==='POST'){
    localStorage.removeItem(stateKey);localStorage.removeItem('split.restaurant');localStorage.removeItem('split.publicBase');
    for(const key of Object.keys(sessionStorage))if(key.startsWith('split.guest.'))sessionStorage.removeItem(key);
    return reply({ok:true});
  }
  const s=state();
  if(path==='/health')return reply({status:'ok',demo:true,name:'S-plit',presentation:true});
  if((path==='/auth/demo'||path==='/auth/login')&&method==='POST'){
    const slug=String(body['slug']);if(!Object.hasOwn(s.tenants,slug))return fail('Restaurante de ejemplo no encontrado.',404);
    s.selected=slug;s.role=body['role']==='KITCHEN'||String(body['email']).startsWith('cocina@')?'KITCHEN':'ADMIN';save(s);return reply(staff(s,s.tenants[slug]));
  }
  if(path==='/auth/logout'){s.selected=null;save(s);return reply({ok:true});}
  if(path==='/auth/register')return fail('La presentación no crea cuentas reales ni guarda contraseñas.',403);
  if(path==='/account'){
    if(!s.selected)return fail('Inicia sesión en la demostración.',401);
    return reply({staff:staff(s,s.tenants[s.selected]),active:true,demo:true,billing:null,setup:1000000,monthly:150000,providers:[],dinerProviders:[],renewalMode:'MANUAL'});
  }
  if(path==='/account/checkout'||path.endsWith('/checkout'))return fail('Los cobros reales no están disponibles en la presentación.',403);
  if(path.startsWith('/staff/')){
    if(!s.selected)return fail('Selecciona un restaurante de ejemplo.',401);
    const t=s.tenants[s.selected],displayedTenant=headers.get('X-Split-Tenant');
    if(displayedTenant&&displayedTenant!==t.restaurant.id)return fail('El restaurante cambió en otra pestaña. Actualiza antes de guardar.',409);
    if(path==='/staff/kitchen'&&method==='GET')return reply({restaurant:t.restaurant,products:[],tables:[],orders:t.orders.filter(o=>o.paymentStatus==='PAID').map(o=>{const {subtotal,tip,total,...rest}=visibleOrder(o);return {...rest,items:rest.items.map(({unitPrice,...item})=>item)};}),staff:staff(s,t),demo:true});
    if(path==='/staff/data'&&method==='GET'){
      if(s.role!=='ADMIN')return fail('Acceso reservado a administración.',403);
      return reply({restaurant:t.restaurant,products:t.products,tables:t.tables.map(table=>({...table,activeOrders:t.orders.filter(o=>o.tableNumber===table.number&&activeStatuses.includes(o.status)).length})),orders:[...t.orders].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(visibleOrder),staff:staff(s,t),demo:true});
    }
    if(path==='/staff/orders'&&method==='GET'){
      if(s.role!=='ADMIN')return fail('Acceso reservado a administración.',403);
      const page=Math.max(1,Number(url.searchParams.get('page')||1)),limit=Math.min(200,Math.max(1,Number(url.searchParams.get('limit')||50))),search=(url.searchParams.get('search')||'').toLowerCase(),status=url.searchParams.get('status')||'ALL';
      const orders=[...t.orders].filter(o=>(status==='ALL'||status==='ACTIVE'&&activeStatuses.includes(o.status)||o.status===status)&&`${o.number} ${o.guestName} ${o.tableNumber}`.toLowerCase().includes(search)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
      return reply({items:orders.slice((page-1)*limit,page*limit).map(visibleOrder),total:orders.length,page,pageSize:limit,hasMore:page*limit<orders.length});
    }
    const statusMatch=path.match(/^\/staff\/orders\/([^/]+)\/status$/);
    if(statusMatch&&method==='POST'){
      const o=t.orders.find(o=>o.id===statusMatch[1]);if(!o)return fail('Pedido no encontrado.',404);
      const next:Record<string,string>={SENT_TO_BAR:'PREPARING',PREPARING:'READY',READY:'COMPLETED'};
      if(o.paymentStatus!=='PAID'||next[o.status]!==body['status'])return fail('El pedido no puede pasar a ese estado.');
      o.status=String(body['status']);o.updatedAt=new Date().toISOString();save(s);return reply(visibleOrder(o));
    }
    if(s.role!=='ADMIN')return fail('Esta acción corresponde a administración.',403);
    if(path==='/staff/theme'&&method==='PUT'){
      if(!/^#[\da-f]{6}$/i.test(String(body['primaryColor']))||!/^#[\da-f]{6}$/i.test(String(body['backgroundColor']))||!String(body['name']||'').trim())return fail('Revisa el nombre y los colores.');
      const r=t.restaurant;t.restaurant={...r,name:String(body['name']).slice(0,100),tagline:String(body['tagline']||'').slice(0,160),logoText:String(body['logoText']||'').slice(0,8),primaryColor:String(body['primaryColor']),backgroundColor:String(body['backgroundColor']),acceptingOrders:body['acceptingOrders']===true};save(s);return reply({ok:true});
    }
    const productMatch=path.match(/^\/staff\/products(?:\/([^/]+))?$/);
    if(productMatch&&(method==='POST'||method==='PUT')){
      const existing=productMatch[1]?t.products.find(p=>p.id===productMatch[1]):undefined;if(method==='PUT'&&!existing)return fail('Producto no encontrado.',404);
      if(!String(body['name']||'').trim()||!Number.isInteger(body['price'])||Number(body['price'])<=0)return fail('Revisa el nombre y el precio del producto.');
      const product:Product={id:existing?.id||crypto.randomUUID(),name:String(body['name']).slice(0,100),description:String(body['description']||'').slice(0,300),category:String(body['category']||'Platos fuertes'),price:Number(body['price']),image:String(body['image']||'tacos'),available:body['available']===true,featured:body['featured']===true};
      if(existing)t.products[t.products.indexOf(existing)]=product;else t.products.push(product);save(s);return reply({id:product.id});
    }
    const tableMatch=path.match(/^\/staff\/tables(?:\/([^/]+))?$/);
    if(tableMatch&&(method==='POST'||method==='PUT')){
      const existing=tableMatch[1]?t.tables.find(table=>table.id===tableMatch[1]):undefined;if(method==='PUT'&&!existing)return fail('Mesa no encontrada.',404);
      const number=Number(body['number']),seats=Number(body['seats']);if(!Number.isInteger(number)||number<1||number>999||!Number.isInteger(seats)||seats<1||seats>30||t.tables.some(table=>table.number===number&&table.id!==existing?.id))return fail('Revisa el número de mesa y su capacidad.');
      const table:DiningTable={id:existing?.id||crypto.randomUUID(),number,seats,qrToken:existing?.qrToken||crypto.randomUUID(),active:body['active']===true,activeOrders:0};
      if(existing)t.tables[t.tables.indexOf(existing)]=table;else t.tables.push(table);save(s);return reply({id:table.id});
    }
    const refundMatch=path.match(/^\/staff\/orders\/([^/]+)\/refund$/);
    if(refundMatch&&method==='POST'){
      const o=t.orders.find(o=>o.id===refundMatch[1]);if(!o)return fail('Pedido no encontrado.',404);if(!['PAID','REFUNDED'].includes(o.paymentStatus))return fail('El pedido no tiene un pago confirmado.');
      o.status='CANCELLED';o.paymentStatus='REFUNDED';o.updatedAt=new Date().toISOString();save(s);return reply(visibleOrder(o));
    }
  }
  const route=path.match(/^\/public\/([^/]+)\/(.*)$/);
  if(route){
    const [,slug,action]=route;if(!Object.hasOwn(s.tenants,slug))return fail('Restaurante no encontrado.',404);const t=s.tenants[slug];
    if(action==='payment-methods')return reply({providers:[],demo:true});
    if(action==='menu'&&method==='GET'){
      const qr=url.searchParams.get('table'),table=t.tables.find(table=>table.qrToken===qr)||null;if(qr&&!table)return fail('Mesa no encontrada.',404);
      return reply({restaurant:t.restaurant,products:t.products,table,demo:true} satisfies MenuData);
    }
    if(action==='session'&&method==='POST'){
      const table=t.tables.find(table=>table.qrToken===body['qrToken']&&table.active);if(!table)return fail('Esta mesa no está disponible.',404);
      const token=crypto.randomUUID();s.sessions[token]={slug,tableId:table.id};save(s);return reply({token});
    }
    const token=headers.get('X-Guest-Token')||'',session=s.sessions[token];
    if(!session||session.slug!==slug)return fail('Vuelve a abrir el menú para comenzar una sesión de ejemplo.',401);
    if(action==='orders'&&method==='GET')return reply(t.orders.filter(o=>o.guestToken===token).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(visibleOrder));
    if(action==='orders'&&method==='POST'){
      const {requestKey,...payload}=body,requestHash=JSON.stringify(payload),existing=t.orders.find(o=>o.guestToken===token&&o.requestKey===requestKey);
      if(existing)return existing.requestHash===requestHash?reply(visibleOrder(existing)):fail('El contenido del pedido cambió. Vuelve a intentarlo.');
      const table=t.tables.find(table=>table.id===session.tableId&&table.active);if(!table||!t.restaurant.acceptingOrders)return fail('El restaurante pausó los pedidos.');
      if(!String(body['guestName']||'').trim()||!requestKey)return fail('Escribe tu nombre.');
      const items=body['items'] as {productId:string;quantity:number}[];
      if(!Array.isArray(items)||!items.length||items.length>40||items.some(i=>!Number.isInteger(i.quantity)||i.quantity<1||i.quantity>20||!t.products.some(p=>p.id===i.productId&&p.available)))return fail('Revisa los productos de tu pedido.');
      const tipPercent=Number(body['tipPercent']);if(![0,5,10,15,20].includes(tipPercent))return fail('Propina inválida.');
      const lines=items.map(i=>{const p=t.products.find(p=>p.id===i.productId)!;return {productId:p.id,name:p.name,unitPrice:p.price,quantity:i.quantity};});
      const subtotal=lines.reduce((n,i)=>n+i.unitPrice*i.quantity,0),tip=Math.round(subtotal*tipPercent/100),now=new Date().toISOString();
      const o:DemoOrder={id:crypto.randomUUID(),number:s.nextNumber++,guestName:String(body['guestName']).slice(0,60),notes:String(body['notes']||'').slice(0,240),status:'PAYMENT_PENDING',paymentStatus:'PENDING',subtotal,tip,total:subtotal+tip,currency:'MXN',createdAt:now,updatedAt:now,tableNumber:table.number,items:lines,guestToken:token,requestKey:String(requestKey),requestHash};
      t.orders.push(o);save(s);return reply(visibleOrder(o));
    }
    const paymentMatch=action.match(/^orders\/([^/]+)\/demo-payment$/);
    if(paymentMatch&&method==='POST'){
      const o=t.orders.find(o=>o.id===paymentMatch[1]&&o.guestToken===token);if(!o)return fail('Pedido no encontrado.',404);
      if(o.paymentStatus==='PAID')return reply(visibleOrder(o));if(o.status!=='PAYMENT_PENDING')return fail('Este pedido ya está cerrado.');
      o.paymentStatus=body['success']===true?'PAID':'FAILED';if(o.paymentStatus==='PAID')o.status='SENT_TO_BAR';o.updatedAt=new Date().toISOString();save(s);return reply(visibleOrder(o));
    }
  }
  return fail('Esta acción no forma parte de la presentación.',404);
}
export const transport:typeof fetch = async (input,init) => {
  // Serialise local edits across tabs when the browser supports Web Locks.
  if(globalThis.navigator?.locks)return navigator.locks.request(stateKey,()=>perform(input,init));
  return perform(input,init);
};
