import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../dist/presentation/browser');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'};
createServer(async(req,res)=>{
  try {
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=path.resolve(root,'.'+pathname);
    if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403).end();return;}
    if(pathname.startsWith('/api/')){res.writeHead(404).end('This presentation has no API');return;}
    let content,extension=path.extname(file);
    try{content=await readFile(file);}catch{if(extension){res.writeHead(404).end();return;}extension='.html';content=await readFile(path.join(root,'index.html'));}
    res.writeHead(200,{'Content-Type':types[extension]||'application/octet-stream','Cache-Control':'no-store'}).end(content);
  }catch{res.writeHead(500).end();}
}).listen(4317,'127.0.0.1',()=>console.log('Presentación local: http://127.0.0.1:4317'));
