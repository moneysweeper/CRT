import {startDashboard,detect} from './turtlesoup.mjs'
import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
const tmp=await mkdtemp(path.join(tmpdir(),'dash-'))
const env={TELEGRAM_ALERTS_ENABLED:'true',TELEGRAM_BOT_TOKEN:'mock',TELEGRAM_CHAT_ID:'mock',OB_ALERT_STATE_FILE:path.join(tmp,'ob.json')}
let t=Date.UTC(2026,3,2,23,59,20),fail=true,checks=0
const sent=[]
async function request(url,options){
 if(url.includes('telegram.org')){
   if(fail){fail=false;throw Error('mock')}
   sent.push(JSON.parse(options.body).text)
   return Response.json({ok:true})
 }
 const q=new URL(url).searchParams,f=q.get('interval'),step=parseInt(f)*{m:60000,h:3600000,d:86400000}[f.at(-1)],end=+q.get('endTime')
 return Response.json(Array.from({length:305},(_,i)=>{
   const base=100+10*Math.sin(i*.15+(q.get('symbol')==='BTCUSDT'?1:0)),last=end-(304-i)*step
   return [last-step+1,base,base+1,base-1,base+.5,1,last]
 }))
}
const options={env,request,now:()=>t,run:false,scan(...args){checks++;detect(...args);return [[1,'test',100,90,120],[-1,'second',99]]}}
const m=startDashboard(options)
await m.tick()
assert.equal(checks,0)
t+=60000
await Promise.all([m.tick(),m.tick()])
console.log(m.status.errors)
assert.equal(sent.length,4)
await m.tick()
assert.equal(sent.length,5)
assert.match(sent[0],/second/)
assert.deepEqual(m.status.errors,{})
await startDashboard(options).tick()
assert.equal(sent.length,5)
console.log('baseline, all models, aggregation, retry, concurrency and restart OK')