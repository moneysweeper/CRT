import assert from 'node:assert/strict'
import {signals} from './crypto-alerts.mjs'
const end=Date.UTC(2026,0,2)
const prices=[[9,6,8],[12,8,10],[10,7,9],[13,9,11],[10,5,6],[9,4,5],[10,6,9],[8,5,6],[5,2,3]]
const bars=prices.map(([high,low,close],i)=>({time:end-(9-i)*1800000,closeTime:end-(8-i)*1800000-1,open:close,high,low,close,volume:10}))
for(const p of ['30m','1h','4h'])assert(signals(bars,p,end).some(m=>m.includes('ICT 5단계')))
assert.equal(signals(bars,'1d',end).length,0)
const rows=Array.from({length:22},(_,i)=>({time:i*3600000,closeTime:(i+1)*3600000-1,open:9,close:10,high:12,low:i===0?5:6,volume:i+1}))
rows[10].high=20
Object.assign(rows[21],{open:10,close:21,high:22,low:7})
assert.equal(signals(rows,'30m',22*3600000).length,0)
for(const p of ['1h','4h','1d'])assert(signals(rows,p,22*3600000).some(m=>m.includes('오더블록')))
