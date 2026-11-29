import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {startOrderBlockMonitor} from './telegram-alerts.mjs';
let alertMonitor=null;

const root = path.resolve(fileURLToPath(new URL('./dist/',import.meta.url)));
const cache = new Map();
const stocks = new Set(['005930.KS','066570.KS']);
const hour = 3600000, day = 24*hour;
export function convertChart(result, interval) {
  const quotes = result.indicators.quote[0];
  const groups = new Map();
  for (let i=0;i<(result.timestamp ?? []).length;i++) {
    if (![quotes.open[i],quotes.high[i],quotes.low[i],quotes.close[i]].every(Number.isFinite)) continue;
    const timestamp = result.timestamp[i]*1000;
    const local = new Date(timestamp+9*hour);
    const date = Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate());
    let start, end;
    if (interval === '1w') {
      start = date-((local.getUTCDay()+6)%7)*day;
      end = start+4*day+6.5*hour;
    } else if (interval === '1d') {start=date;end=date+6.5*hour;}
    else {
      // Korean regular session starts at 09:00 KST (00:00 UTC).
      const duration = {'4h':4*hour,'1h':hour,'30m':hour/2,'15m':hour/4,'5m':hour/12}[interval];
      start = date+Math.floor((timestamp-date)/duration)*duration;
      end = Math.min(start+duration,date+6.5*hour);
      if (timestamp < date || timestamp >= date+6.5*hour) continue;
    }
    let bar = groups.get(start);
    if (!bar) {bar={time:start,open:quotes.open[i],high:quotes.high[i],low:quotes.low[i],close:quotes.close[i],volume:0,closeTime:end-1};groups.set(start,bar);}
    bar.high=Math.max(bar.high,quotes.high[i]);bar.low=Math.min(bar.low,quotes.low[i]);
    bar.close=quotes.close[i];bar.volume+=quotes.volume[i] ?? 0;
  }
  return [...groups.values()].sort((a,b)=>a.time-b.time);
}
async function stockBars(symbol,interval) {
  const source = ['1d','1w'].includes(interval) ? '1d' : ['1h','4h'].includes(interval) ? '60m' : interval;
  const key=symbol+':'+source;
  let item=cache.get(key);
  if (!item || item.until<Date.now()) {
    item={until:Date.now()+30000,promise:(async()=>{
      const query=new URLSearchParams({interval:source,range:source==='1d'?'10y':source==='60m'?'2y':'1mo',includePrePost:'false'});
      const response=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+'?'+query,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('Yahoo HTTP '+response.status);
      const data=await response.json();
      if(data.chart?.error || !data.chart?.result?.[0])throw Error('주식 시세 응답이 없습니다.');
      return data.chart.result[0];
    })()};
    cache.set(key,item);
    item.promise.catch(()=>cache.delete(key));
  }
  return convertChart(await item.promise,interval);
}
export function createServer() {
  return http.createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://localhost');
      if(url.pathname==='/healthz') {
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify({status:'ok',stockApi:true,telegramAlerts:alertMonitor?.status??{enabled:false}}));return;
      }
      if(url.pathname==='/api/stocks') {
        const symbol=url.searchParams.get('symbol'),interval=url.searchParams.get('interval');
        if(!stocks.has(symbol)||!['1w','1d','4h','1h','30m','15m','5m'].includes(interval)){res.writeHead(400);res.end('Invalid stock or interval');return;}
        const end=Number(url.searchParams.get('endTime')??Date.now());
        const limit=Math.min(5000,Math.max(1,Number(url.searchParams.get('limit')??100)));
        const bars=(await stockBars(symbol,interval)).filter(bar=>bar.time<=end).slice(-limit);
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(bars));return;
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
  createServer().listen(port,host,()=>console.log('CRT server listening on '+host+':'+port));
}
