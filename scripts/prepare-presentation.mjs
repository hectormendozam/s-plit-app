import { cp, mkdir, readFile, readdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const output=path.join(root,'dist/presentation/browser');
const destination=path.join(root,'showcase-site/public');
await readFile(path.join(output,'index.html'));
await mkdir(destination,{recursive:true});
// Remove only obsolete compiler-generated assets; preserve user assets and optional thumbnails.
const currentAssets=new Set(await readdir(output));
for(const name of await readdir(destination)){
  if(/^(?:main|chunk|styles)-[A-Z0-9]+\.(?:js|css)$/.test(name)&&!currentAssets.has(name)){
    const file=path.resolve(destination,name);
    if(path.dirname(file)!==path.resolve(root,'showcase-site/public'))throw new Error('Unexpected asset location');
    await unlink(file);
  }
}
// Copy only compiled web assets; never package the backend, local database, .env or caches.
await cp(output,destination,{recursive:true});
await cp(path.join(root,'dist/presentation/3rdpartylicenses.txt'),path.join(destination,'3rdpartylicenses.txt'));
await writeFile(path.join(destination,'robots.txt'),'User-agent: *\nDisallow: /\n');
await writeFile(path.join(destination,'_redirects'),'/* /index.html 200\n');
await writeFile(path.join(destination,'_headers'),'/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n');
await writeFile(path.join(root,'showcase-site/README.md'),'# S-plit · Presentación\n\nSitio estático generado mediante `npm run build:presentation` y `npm run prepare:presentation` desde S-plit. Contiene exclusivamente recursos web y datos ficticios. No se conecta a NestJS, PostgreSQL ni pasarelas. El acceso se administra en Sites.\n');
const files=await readdir(destination);
if(files.some(file=>/\.env|\.jar|\.map$/.test(file)))throw new Error('Unexpected deployment asset');
console.log('Presentación preparada en showcase-site/public. Acceso privado controlado por el alojamiento.');
