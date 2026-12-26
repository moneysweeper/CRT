import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// Run exactly the same MPL-2.0 Flux Charts adaptation as the browser.
const engine=vm.createContext({});
vm.runInContext(readFileSync(new URL('./dist/order-block.js',import.meta.url),'utf8')+'\nglobalThis.obEngine={calculateOrderBlocks,orderBlockSettings};',engine);
const names={'005930.KS':'삼성전자','066570.KS':'LG전자'};
const intervalLabels={'1h':'1시간봉','4h':'4시간봉','1d':'일봉'};
const kstTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format;
export function newOrderBlockEvents(rows,cutoff,settings={}) {
  const events=[];
  engine.obEngine.calculateOrderBlocks(rows,cutoff,{...engine.obEngine.orderBlockSettings,...settings},zone=>events.push(zone));
  return events;
}
export function alertKey(symbol,event,interval='1h') {return [symbol,interval,event.formedAt,event.bullish?'bull':'bear'].join(':');}
export function formatAlert(symbol,event,interval='1h') {
  const price=value=>value.toLocaleString('en-US',{maximumFractionDigits:8});
  const label=intervalLabels[interval];
  return ['[CRT] '+label+' 신규 Order Block',names[symbol]+' · '+(event.bullish?'상승 OB':'하락 OB'),
    '고가 '+price(event.top)+' / 저가 '+price(event.bottom)+(symbol.endsWith('.KS')?' KRW':' USDT'),
    '거래량 '+price(event.obVolume),'발생 봉 '+kstTime(event.formedAt)+' (KST)',
    '봉 확정 '+kstTime(event.confirmedAt)+' (KST)',
    ...(symbol.endsWith('.KS')?['Yahoo 지연 시세 기준']:[])].join('\n');
}
export async function sendTelegram(token,chatId,text,request=fetch) {
  const response=await request('https://api.telegram.org/bot'+token+'/sendMessage',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({chat_id:chatId,text}),signal:AbortSignal.timeout(15000)
  });
  const data=await response.json();
  if(!response.ok||!data.ok)throw Error('Telegram send failed ('+response.status+')');
}
export function createMonitor({stockBars,env=process.env,request=fetch,now=Date.now,saveState,loadState,log=console.log}) {
  const symbols=Object.keys(names);
  const intervals=Object.keys(intervalLabels);
  const status={enabled:env.TELEGRAM_ALERTS_ENABLED==='true',configured:!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID),ifvgEnabled:false,symbols,intervals,lastCheck:null,lastSent:null,errors:{}};
  const settings={...engine.obEngine.orderBlockSettings,swingLength:Number(env.OB_ALERT_SWING_LENGTH||10),maxATRMult:Number(env.OB_ALERT_MAX_ATR_MULT||3.5),obEndMethod:env.OB_ALERT_INVALIDATION||'Wick'};
  if(!Number.isInteger(settings.swingLength)||settings.swingLength<3||settings.swingLength>1000||!Number.isFinite(settings.maxATRMult)||settings.maxATRMult<=0||!['Wick','Close'].includes(settings.obEndMethod))throw Error('Invalid Order Block alert settings');
  const file=path.resolve(env.OB_ALERT_STATE_FILE||'.runtime/ob-alert-state.json');
  const save=saveState||(async(state)=>{await mkdir(path.dirname(file),{recursive:true});await writeFile(file+'.tmp',JSON.stringify(state));await rename(file+'.tmp',file);});
  const load=loadState||(async()=>{try{return JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return {};throw e;}});
  let state,busy=false;
  async function processEvents(key,symbol,interval,latest,detect,format) {
    try {
      const checkpoint=state[key];
      if(!checkpoint) {
        state[key]={last:latest,sent:[]};
        await save(state);
      } else if(latest>checkpoint.last) {
        const events=detect().filter(event=>event.formedAt>checkpoint.last&&event.formedAt<=latest);
        for(const event of events) {
          const id=alertKey(symbol,event,interval);
          if(checkpoint.sent.includes(id))continue;
          await sendTelegram(env.TELEGRAM_BOT_TOKEN,env.TELEGRAM_CHAT_ID,format(symbol,event,interval),request);
          checkpoint.sent.push(id);checkpoint.sent=checkpoint.sent.slice(-500);
          await save(state);status.lastSent=new Date(now()).toISOString();
        }
        checkpoint.last=latest;
        await save(state);
      }
      delete status.errors[key];
    }catch(error){status.errors[key]='시세 조회 또는 알림 처리 실패';log('[CRT alerts] '+key+' failed; will retry');}
  }
  async function tick() {
    if(busy||!status.enabled||!status.configured)return;
    busy=true;
    try {
      state??=await load();
      for(const symbol of symbols) {
        for(const interval of intervals) {
        const seriesKey=symbol+':'+interval;
        try {
          const delay=Number(env.OB_ALERT_STOCK_DELAY_SECONDS||1200);
          if(!Number.isFinite(delay)||delay<0)throw Error('Invalid alert delay');
          const cutoff=now()-delay*1000;
          const rows=await stockBars(symbol,interval);
          const closed=rows.filter(row=>row.closeTime<cutoff);
          if(closed.length<settings.swingLength+2)throw Error('Insufficient confirmed candles');
          const latest=closed.at(-1).time;
          // Keep previously saved hourly checkpoints when upgrading the monitor.
          if(!state[seriesKey]&&interval==='1h'&&state[symbol])state[seriesKey]=state[symbol];
          await processEvents(seriesKey,symbol,interval,latest,()=>newOrderBlockEvents(rows,cutoff,settings),formatAlert);
        }catch(error){status.errors[seriesKey]='시세 조회 또는 알림 처리 실패';log('[OB alerts] '+seriesKey+' failed; will retry');}
        }
      }
      status.lastCheck=new Date(now()).toISOString();
    }catch(error){status.errors.state='알림 상태 파일 읽기/저장 실패';log('[OB alerts] state failure; will retry');}
    finally{busy=false;}
  }
  return {status,tick};
}
export function startOrderBlockMonitor(options) {
  const monitor=createMonitor(options);
  if(monitor.status.enabled&&monitor.status.configured) {
    void monitor.tick();
    const seconds=Math.max(30,Number((options.env||process.env).OB_ALERT_POLL_SECONDS)||60);
    const timer=setInterval(()=>void monitor.tick(),seconds*1000);timer.unref();
  } else console.log('[OB alerts] disabled; configure TELEGRAM_ALERTS_ENABLED, TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID');
  return monitor;
}
