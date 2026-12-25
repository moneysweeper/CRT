import {readFile,writeFile,mkdir,rename} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {scanICT} from './ict-stage.mjs'
import {newOrderBlockEvents,sendTelegram} from './telegram-alerts.mjs'

const symbols=['BTC','ETH','SOL','ADA','NEAR']
const frames={'30m':[30,'30분봉'],'1h':[60,'1시간봉'],'4h':[240,'4시간봉'],'1d':[1440,'일봉']}
const stamp=t=>new Date(t+32400000).toISOString().slice(0,16).replace('T',' ')+' KST'

export function signals(rows,period,end){
 const messages=[]
 if(period!=='1d'){
  const input=rows.map(r=>[r.time,r.open,r.high,r.low,r.close])
  for(const s of scanICT(input).pending){
   if(s.gap?.start+2===rows.length-1)messages.push('ICT 5단계 확정 · '+(s.long?'🟢 롱 반등':'🔴 숏 반락')+' 대기\nFVG '+s.gap.lower+' ~ '+s.gap.upper+' USDT')
  }
 }
 if(period!=='30m'){
  for(const b of newOrderBlockEvents(rows,end)){
   if(b.confirmedAt===end)messages.push('오더블록 확정 · '+(b.bullish?'🟢 상승':'🔴 하락')+'\n'+b.bottom+' ~ '+b.top+' USDT')
  }
 }
 return messages
}

async function candles(symbol,period,end){
 for(const host of ['data-api.binance.vision','api.binance.com']){
  try{
   const query=new URLSearchParams({symbol:symbol+'USDT',interval:period,endTime:String(end-1),limit:'310'})
   const r=await fetch('https://'+host+'/api/v3/klines?'+query,{signal:AbortSignal.timeout(8000)})
   if(!r.ok)continue
   const data=await r.json()
   if(data.length>=299&&Number(data.at(-1)[6])+1===end)return data.map(row=>{
    const [time,open,high,low,close,volume,closeTime]=row.slice(0,7).map(Number)
    return {time,open,high,low,close,volume,closeTime}
   })
  }catch{}
 }
 throw Error('Binance candles unavailable')
}

export async function run({state,save,send,read=candles,now=Date.now()}){
 const failed=[]
 for(const [period,[minutes,label]] of Object.entries(frames)){
  const step=minutes*60000,end=Math.floor((now-10000)/step)*step
  for(const symbol of symbols){
   const key=symbol+period
   // Start with the most recent half-hour boundary. Catch up delayed runs for up to 3 hours.
   const last=state[key]??(now-end<1800000?end-step:end)
   state[key]=last
   if(last>=end){state[key]=last;continue}
   try{
    const series=await read(symbol,period,end)
    for(let t=Math.max(last+step,end-Math.floor(10800000/step)*step);t<=end;t+=step){
     const rows=series.filter(r=>r.closeTime<t).slice(-299)
     if(rows.at(-1)?.closeTime+1!==t)throw Error('Missing close')
     const hits=signals(rows,period,t)
     if(hits.length)await send([symbol+'/USDT · '+label,...hits,'확정 '+stamp(t)].join('\n'))
     state[key]=t
     await save(state)
    }
   }catch{failed.push(key)}
  }
 }
 await save(state)
 if(failed.length)throw Error('Failed checks: '+failed.join(', '))
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chat}=process.env
 if(!token||!chat)throw Error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Actions secrets')
 const file='.runtime/crypto.json'
 await mkdir('.runtime',{recursive:true})
 const state=await readFile(file,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return {};throw e})
 await run({state,save:async s=>{
  await writeFile(file+'.tmp',JSON.stringify(s))
  await rename(file+'.tmp',file)
 },send:async text=>{
  await sendTelegram(token,chat,text)
  await new Promise(resolve=>setTimeout(resolve,1100))
 }})
 console.log('Crypto scan complete')
}
