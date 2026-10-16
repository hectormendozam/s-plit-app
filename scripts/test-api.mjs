import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
const base=process.env.SPLIT_TEST_URL||'http://127.0.0.1:8080';
const fixtureIds=[];
let checks=0;
async function call(path,{method='GET',body,cookie,token,status=200,origin=base,displayedTenant}={}){
  const response=await fetch(base+'/api'+path,{method,headers:{'Origin':origin,...(body!==undefined?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...(token?{'X-Guest-Token':token}:{}),...(displayedTenant?{'X-Split-Tenant':displayedTenant}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  assert.equal(response.status,status,`${method} ${path}: ${JSON.stringify(data)}`);checks++;
  return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
const health=(await call('/health')).data;
assert.equal(health.demo,true,'This suite only runs against an explicit demo environment.');
await call('/staff/data',{status:401});
await call('/auth/demo',{method:'POST',body:{slug:'lumbre',role:'ADMIN'},origin:'https://another-origin.invalid',status:403});
await call('/auth/login',{method:'POST',body:{slug:'lumbre',email:'admin@split.demo',password:'wrong'},status:401});
const a=(await call('/auth/demo',{method:'POST',body:{slug:'lumbre',role:'ADMIN'}})).cookie;
const b=(await call('/auth/demo',{method:'POST',body:{slug:'oliva',role:'ADMIN'}})).cookie;
const k=(await call('/auth/demo',{method:'POST',body:{slug:'lumbre',role:'KITCHEN'}})).cookie;
const dataA=(await call('/staff/data',{cookie:a})).data;
const dataB=(await call('/staff/data',{cookie:b})).data;
const productBody=p=>({name:p.name,description:p.description,category:p.category,nameEn:p.nameEn,descriptionEn:p.descriptionEn,categoryEn:p.categoryEn,price:p.price,image:p.image,available:p.available,featured:p.featured});
const themeBody=r=>({name:r.name,tagline:r.tagline,primaryColor:r.primaryColor,backgroundColor:r.backgroundColor,logoText:r.logoText,acceptingOrders:r.acceptingOrders});
await call('/staff/theme',{method:'PUT',cookie:b,body:themeBody(dataA.restaurant),displayedTenant:dataA.restaurant.id,status:409});
const product=dataA.products.find(p=>p.available);
const table=dataA.tables.find(t=>t.active);
const path='/public/lumbre';
await call('/public/oliva/menu?table='+table.qrToken,{status:404});
await call('/staff/theme',{method:'PUT',cookie:k,body:themeBody(dataA.restaurant),status:403});
await call('/staff/products/'+product.id,{method:'PUT',cookie:k,body:productBody(product),status:403});
await call('/staff/products/'+product.id,{method:'PUT',cookie:b,body:productBody(product),status:404});
const g1=(await call(path+'/session',{method:'POST',body:{qrToken:table.qrToken}})).data.token;
const g2=(await call(path+'/session',{method:'POST',body:{qrToken:table.qrToken}})).data.token;
await call('/public/oliva/orders',{token:g1,status:401});
await call(path+'/orders',{method:'POST',token:g1,body:{guestName:'Prueba API',notes:'',tipPercent:0,items:[{productId:product.id,quantity:-1}],requestKey:randomUUID()},status:400});
await call(path+'/orders',{method:'POST',token:g1,body:{guestName:'Prueba API',notes:'',tipPercent:0,items:[{productId:dataB.products[0].id,quantity:1}],requestKey:randomUUID()},status:400});
const payload={guestName:'Prueba API',notes:'Pedido de verificación automatizada',tipPercent:10,items:[{productId:product.id,quantity:2}],requestKey:randomUUID()};
try {
  const simultaneous=await Promise.all(Array.from({length:4},()=>call(path+'/orders',{method:'POST',token:g1,body:payload})));
  const order=simultaneous[0].data;fixtureIds.push(order.id);
  assert.ok(simultaneous.every(r=>r.data.id===order.id),'Concurrent retries must return the same order');checks++;
  assert.equal(order.subtotal,product.price*2,'Server must calculate product prices');checks++;
  assert.equal(order.total,product.price*2+Math.round(product.price*2*.1));checks++;
  assert.equal(order.status,'PAYMENT_PENDING');checks++;
  const own=(await call(path+'/orders',{token:g2})).data;assert.equal(own.length,0,'Another guest at the same table must not see the order');checks++;
  await call(path+'/orders',{method:'POST',token:g1,body:{...payload,tipPercent:15},status:400});
  await call('/staff/orders/'+order.id+'/status',{method:'POST',cookie:k,body:{status:'PREPARING'},status:400});
  await call(path+'/orders/'+order.id+'/demo-payment',{method:'POST',token:g2,body:{success:true},status:404});
  const failed=(await call(path+'/orders/'+order.id+'/demo-payment',{method:'POST',token:g1,body:{success:false}})).data;
  assert.equal(failed.paymentStatus,'FAILED');assert.equal(failed.status,'PAYMENT_PENDING');checks+=2;
  const successes=await Promise.all(Array.from({length:3},()=>call(path+'/orders/'+order.id+'/demo-payment',{method:'POST',token:g1,body:{success:true}})));
  assert.ok(successes.every(r=>r.data.status==='SENT_TO_BAR'));checks++;
  const second=(await call(path+'/orders',{method:'POST',token:g2,body:{...payload,requestKey:randomUUID(),guestName:'Prueba API segunda persona'}})).data;fixtureIds.push(second.id);
  assert.notEqual(second.id,order.id);checks++;
  const isolated=(await call('/staff/data',{cookie:b})).data;
  assert.ok(!isolated.orders.some(o=>fixtureIds.includes(o.id)));checks++;
  await call('/staff/orders/'+order.id+'/status',{method:'POST',cookie:b,body:{status:'PREPARING'},status:404});
  for(const status of ['PREPARING','READY','COMPLETED']){
    const current=(await call('/staff/orders/'+order.id+'/status',{method:'POST',cookie:k,body:{status}})).data;assert.equal(current.status,status);checks++;
  }
  await call('/staff/orders/'+order.id+'/status',{method:'POST',cookie:k,body:{status:'READY'},status:400});
  await call('/staff/orders/'+order.id+'/refund',{method:'POST',cookie:k,body:{},status:403});
  const refunded=(await call('/staff/orders/'+order.id+'/refund',{method:'POST',cookie:a,body:{}})).data;
  assert.equal(refunded.paymentStatus,'REFUNDED');checks++;
  await call('/staff/orders/'+order.id+'/refund',{method:'POST',cookie:a,body:{}});
  await call(path+'/orders/'+order.id+'/demo-payment',{method:'POST',token:g1,body:{success:true},status:400});
  try {
    await call('/staff/products/'+product.id,{method:'PUT',cookie:a,body:{...productBody(product),available:false}});
    await call(path+'/orders',{method:'POST',token:g1,body:{...payload,requestKey:randomUUID()},status:400});
  } finally {await call('/staff/products/'+product.id,{method:'PUT',cookie:a,body:productBody(product)});}
  try {
    await call('/staff/theme',{method:'PUT',cookie:a,body:{...themeBody(dataA.restaurant),primaryColor:'#455f86',acceptingOrders:false}});
    const themed=(await call(path+'/menu')).data;assert.equal(themed.restaurant.primaryColor,'#455f86');checks++;
    assert.equal((await call('/public/oliva/menu')).data.restaurant.primaryColor,dataB.restaurant.primaryColor);checks++;
    await call(path+'/orders',{method:'POST',token:g1,body:{...payload,requestKey:randomUUID()},status:400});
  } finally {await call('/staff/theme',{method:'PUT',cookie:a,body:themeBody(dataA.restaurant)});}
  const alternating=await Promise.all(Array.from({length:12},(_,i)=>call('/staff/data',{cookie:i%2?a:b}).then(r=>({i,data:r.data}))));
  for(const {i,data} of alternating){const tenant=(i%2?dataA:dataB).restaurant.id;assert.ok(data.products.every(p=>p.tenantId===tenant),'Tenant context leaked through connection pool');checks++;}
  await call('/auth/logout',{method:'POST',cookie:a,body:{}});await call('/staff/data',{cookie:a,status:401});
  console.log(`PASS: ${checks} HTTP and business-rule checks against PostgreSQL.`);
} finally {
  await mkdir('tmp',{recursive:true});
  await writeFile('tmp/api-test-orders.txt',fixtureIds.join('\n'));
}
