import assert from 'node:assert/strict';
import {createMonitor,newOrderBlockEvents,formatAlert,sendTelegram,alertKey} from './telegram-alerts.mjs';
const hour=3600000;
const rows=Array.from({length:25},(_,i)=>({time:i*hour,closeTime:(i+1)*hour-1,open:9,close:10,high:12,low:i===0?5:6,volume:i+1}));
rows[10].high=20;Object.assign(rows[21],{open:10,close:21,high:22,low:7});
assert.equal(newOrderBlockEvents(rows,21*hour).length,0);
const events=newOrderBlockEvents(rows,22*hour);assert.equal(events.length,1);
assert.equal(events[0].formedAt,21*hour);assert.equal(events[0].obVolume,63);
assert(formatAlert('005930.KS',events[0]).includes('삼성전자'));
let clock=21*hour,stored={},sends=0,fail=true;
const env={TELEGRAM_ALERTS_ENABLED:'true',TELEGRAM_BOT_TOKEN:'TEST_ONLY',TELEGRAM_CHAT_ID:'TEST_CHAT',OB_ALERT_SYMBOLS:'005930.KS',OB_ALERT_STOCK_DELAY_SECONDS:'0',OB_ALERT_INTERVALS:'1h'};
const requests=[];
const options={env,now:()=>clock,stockBars:async(s,i)=>s==='005930.KS'&&i==='1h'?rows:rows.slice(0,21),loadState:async()=>structuredClone(stored),saveState:async state=>{stored=structuredClone(state);},log:()=>{},request:async(url,options)=>{
  requests.push(JSON.parse(options.body));sends++;
  return {ok:!fail,status:fail?500:200,json:async()=>({ok:!fail})};
}};
const monitor=createMonitor(options);
await monitor.tick();assert.equal(sends,0,'Initial baseline must not send historical OBs');
clock=22*hour;await monitor.tick();assert.equal(sends,1);assert(monitor.status.errors['005930.KS:1h']);
assert.equal(stored['005930.KS:1h'].last,20*hour,'Failed delivery must not advance checkpoint');
fail=false;await monitor.tick();assert.equal(sends,2);assert.equal(requests[1].chat_id,'TEST_CHAT');assert(requests[1].text.includes('1시간봉 신규'));
await monitor.tick();assert.equal(sends,2,'Same closed candle must not resend');
const restarted=createMonitor(options);await restarted.tick();assert.equal(sends,2,'Saved cursor must survive restart');
clock=23*hour;await Promise.all([monitor.tick(),monitor.tick()]);assert.equal(sends,2,'Existing zone must not count as new');
assert(!JSON.stringify(monitor.status).includes('TEST_ONLY'));
const disabled=createMonitor({...options,env:{}});await disabled.tick();assert.equal(sends,2);
await assert.rejects(()=>sendTelegram('test','chat','text',async()=>({ok:false,status:403,json:async()=>({ok:false})})));
let multiClock=0,multiState={},fourHourFailure=true;
const messages=[],requestedIntervals=[];
const multiOptions={...options,env:{...env,OB_ALERT_INTERVALS:'5m',OB_ALERT_SYMBOLS:'BTCUSDT',IFVG_ALERTS_ENABLED:'true'},now:()=>multiClock,
  stockBars:async(symbol,interval)=>{requestedIntervals.push(interval);const duration={'1h':hour,'4h':4*hour,'1d':24*hour}[interval];return rows.map((row,index)=>({...row,time:(index-21)*duration,closeTime:(index-20)*duration-1}));},
  loadState:async()=>structuredClone(multiState),saveState:async state=>{multiState=structuredClone(state);},
  request:async(url,options)=>{const text=JSON.parse(options.body).text;messages.push(text);const failure=text.includes('4시간봉')&&fourHourFailure;if(failure)fourHourFailure=false;return {ok:!failure,status:failure?500:200,json:async()=>({ok:!failure})};}
};
const multi=createMonitor(multiOptions);await multi.tick();assert.equal(messages.length,0);
multiClock=24*hour;await multi.tick();assert.equal(messages.length,6);
assert(messages.some(text=>text.includes('1시간봉')));assert(messages.some(text=>text.includes('4시간봉')));assert(messages.some(text=>text.includes('일봉')));
assert(multi.status.errors['005930.KS:4h']);
await multi.tick();assert.equal(messages.length,7,'Only failed 4h delivery retries');
await multi.tick();assert.equal(messages.length,7);
await createMonitor(multiOptions).tick();assert.equal(messages.length,7,'Every timeframe deduplicates after restart');
assert.deepEqual([...new Set(requestedIntervals)],['1h','4h','1d']);
assert.notEqual(alertKey('005930.KS',events[0],'1h'),alertKey('005930.KS',events[0],'4h'));
assert.equal(multi.status.ifvgEnabled,false);
for(const name of ['삼성전자','LG전자'])for(const frame of ['1시간봉','4시간봉','일봉']){
  assert(messages.slice(0,6).some(m=>m.includes(name)&&m.includes(frame+' 신규 Order Block')));
}
const migration=createMonitor({...options,loadState:async()=>({'005930.KS':{last:24*hour,sent:[]}})});
await migration.tick();assert.equal(sends,2,'Legacy hourly cursor is retained');
console.log('Passed confirmed events, startup baseline, retry, deduplication, restart, concurrency, legacy migration, 1h/4h/1d independent alerts and labels. No real Telegram messages sent.');
