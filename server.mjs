import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {stockBars,stockResponse} from './dist/stocks-api.mjs';
export {convertChart} from './dist/stocks-api.mjs';
import {startOrderBlockMonitor} from './telegram-alerts.mjs';
import {startDashboard} from './turtlesoup.mjs';
let dashboard=null;
let alertMonitor=null;

const root = path.resolve(fileURLToPath(new URL('./dist/',import.meta.url)));
export function createServer() {
  return http.createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://localhost');
      if(url.pathname==='/healthz') {
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify({status:'ok',stockApi:true,turtlesoup:dashboard?.status??{enabled:false},telegramAlerts:alertMonitor?.status??{enabled:false}}));return;
      }
      if (url.pathname === '/api/stocks') {
        const response = await stockResponse(url);
        res.writeHead(response.status,Object.fromEntries(response.headers));
        res.end(await response.text());
        return;
      }
      const requested=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
      if(!requested.startsWith(root+path.sep)&&requested!==path.join(root,'index.html')){res.writeHead(403);res.end();return;}
      const data=await readFile(requested);
      res.writeHead(200,{'Content-Type':requested.endsWith('.html')?'text/html; charset=utf-8':requested.endsWith('.js')?'text/javascript; charset=utf-8':'application/octet-stream','Cache-Control':'no-store'});res.end(data);
    }catch(error){res.writeHead(502,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:error.message}));}
  });
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT||process.env.CRT_PORT||8080);
  const host=process.env.PORT ? '0.0.0.0' : '127.0.0.1';
  alertMonitor=startOrderBlockMonitor({stockBars});
  dashboard=startDashboard();
  createServer().listen(port,host,()=>console.log('CRT server listening on '+host+':'+port));
}
