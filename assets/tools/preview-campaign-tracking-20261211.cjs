'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');let port=Number(process.argv[2]||8742);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
 let name;try{name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch(_){res.writeHead(400);return res.end();}
 if(name==='/')name='/index.html';
 const file=path.resolve(root,'.'+name);
 const allowed=['/index.html','/production-config.js','/production-guard.js'].includes(name)||/^\/assets\/(?:js|css|html|img|images|fonts)\//.test(name);
 if(!allowed||!file.startsWith(root+path.sep)||!types[path.extname(file)]){res.writeHead(404);return res.end();}
 fs.readFile(file,(e,b)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:b);});
});
server.on('error',e=>{if(e.code==='EADDRINUSE'&&port<8752)server.listen(++port,'127.0.0.1');else{console.error(e);process.exitCode=1;}});
server.listen(port,'127.0.0.1',()=>console.log('Local candidate: http://127.0.0.1:'+server.address().port+' (Live GS endpoint unchanged; private output and repository metadata are not served)'));
