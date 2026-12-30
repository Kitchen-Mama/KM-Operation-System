'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=fs.realpathSync(path.resolve(__dirname,'../web')),logo=path.resolve(__dirname,'../assets/img/logo_only_red.png');
const requested=Number(process.argv[2]||8093);if(!Number.isInteger(requested)||requested<1024||requested>65530)throw Error('PORT_INVALID');
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png'};
let port=requested;
const server=http.createServer((req,res)=>{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
 let name;try{name=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch{res.writeHead(400).end();return;}
 if(name==='/')name='/explore.html';let file=name==='/assets/img/logo_only_red.png'?logo:path.resolve(root,'.'+name);
 try{if(file!==logo){if(!file.startsWith(root+path.sep)||!types[path.extname(file)])throw Error('DENY');file=fs.realpathSync(file);if(!file.startsWith(root+path.sep))throw Error('DENY');}if(!fs.statSync(file).isFile())throw Error('NOT_FILE');}catch{res.writeHead(404).end('Not found');return;}
 res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});if(req.method==='HEAD')res.end();else fs.createReadStream(file).pipe(res);
});
server.on('error',e=>{if(e.code==='EADDRINUSE'&&port<requested+5){port++;server.listen(port,'127.0.0.1');}else{console.error(e.code);process.exitCode=1;}});
server.on('listening',()=>console.log('BRIEF_URL=http://127.0.0.1:'+port+'/explore.html\nROADMAP_URL=http://127.0.0.1:'+port+'/project-roadmap.html'));
server.listen(port,'127.0.0.1');process.on('SIGINT',()=>server.close(()=>process.exit(0)));
