import {scanICT} from './ict-stage.mjs'
import {newOrderBlockEvents} from './telegram-alerts.mjs'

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
