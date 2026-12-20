import {sendTelegram} from './telegram-alerts.mjs'
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises'
import path from 'node:path'
const modes={"video":"일봉 SMT + PSP","cycle":"90분 SMT + 5분 CISD","route":"4시간 FVG + 1시간 스윕","inside":"인사이드 바 + FVG SMT","c3":"90분 C3 + 2분 CISD","reverse":"4시간 POI + 반대편 SMT","classic":"기존 4시간"}
const periods={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}
const minute=60000
export function detect(data,peer,t,intervals){
  const get=(frame,src=data)=>src[frame].filter(b=>b.t<=t).slice(-300)
  const h=get('4h'),m=get('15m'),one=get('1m'),five=get('5m'),hour=get('1h')
  const h2=get('4h',peer),m2=get('15m',peer),two=aggregateClosed(one,2,minute)
  const signals=[]
  for(const frame of intervals){
    if(t%periods[frame])continue
    const bars=get(frame),last=bars.at(-1)
    const bias=dailyContext(get('1d')).bias
    for(const e of analyze(bars,3).events){
      if(e.i===bars.length-1&&e.type!=='BOS')signals.push([e.d,frame+' '+e.type,last.c])
    }
    for(const d of [1,-1]){
      if(bias===-d)continue
      for(const [name,fn] of [['CISD',cisdGaps],['MSS',findGaps]]){
        const z=fn(bars,3,d).zones.at(-1)
        if(z?.hit&&z.end===bars.length-1)signals.push([d,frame+' '+name+' FVG 첫 접촉',z.entry])
      }
    }
  }
  for(const [id,name] of Object.entries(modes)){
    const step=id==='cycle'?5:id==='reverse'?15:id==='c3'?2:1
    if(t%(step*minute))continue
    const {plan,d}=evaluateLiquidity(id,3,h,h2,m,m2,one,five,hour,two,false)
    if(d&&!plan.wait&&plan.hit&&(plan.at??plan.hit.t)===t){
      signals.push([d,'Liquidity · '+name+' ('+step+'분)',plan.entry,plan.stop,plan.target])
    }
  }
  return signals
}
export function message(symbol,t,hits){
  const kst=new Date(t+9*3600000).toISOString().slice(0,16).replace('T',' ')
  return ['[TurtleSoup] '+symbol.replace('USDT','/USDT')+' · '+kst+' KST',
    ...hits.map(([d,name,price,stop,target])=>(d>0?'🟢 롱 ':'🔴 숏 ')+name+' · 기준가 '+fmt(price)+
      (stop!=null&&target!=null?' · 무효 '+fmt(stop)+' · 목표 '+fmt(target):''))].join('\n')
}
export function startDashboard({env=process.env,request=fetch,now=Date.now,run=true,scan=detect}={}){
  const enabled=env.TELEGRAM_ALERTS_ENABLED==='true'&&env.TURTLESOUP_ALERTS_ENABLED!=='false'
  const configured=!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID)
  const intervals=(env.OB_ALERT_INTERVALS||'1h,4h,1d').split(',').map(x=>x.trim()).filter(x=>['1h','4h','1d'].includes(x))
  const symbols=['BTCUSDT','ETHUSDT','SOLUSDT','ADAUSDT','NEARUSDT']
  const status={enabled,configured,symbols,intervals,lastCheck:null,lastSent:null,errors:{}}
  const dir=path.dirname(path.resolve(env.OB_ALERT_STATE_FILE||'.runtime/ob-alert-state.json'))
  const file=path.join(dir,'turtlesoup-v1.json')
  const cache=new Map()
  let busy=false,state
  async function save(){
    await mkdir(dir,{recursive:true})
    await writeFile(file+'.tmp',JSON.stringify(state))
    await rename(file+'.tmp',file)
  }
  async function loadSeries(symbol,frame,cut){
    const step=periods[frame],end=Math.floor(cut/step)*step,key=symbol+frame
    if(cache.get(key)?.at(-1).t===end)return cache.get(key)
    const qs=new URLSearchParams({symbol,interval:frame,limit:'305',endTime:String(end-1)})
    const res=await request('https://data-api.binance.vision/api/v3/klines?'+qs,{signal:AbortSignal.timeout(9000)})
    if(!res.ok)throw Error('market')
    const rows=(await res.json()).map(r=>({t:+r[6]+1,o:+r[1],h:+r[2],l:+r[3],c:+r[4]}))
    if(rows.length<200||rows.at(-1).t!==end||rows.some((b,i)=>!(b.l>0&&b.h>=Math.max(b.c,b.o)&&b.l<=Math.min(b.o,b.c))||(i&&rows[i-1].t+step!==b.t)))throw Error('candles')
    cache.set(key,rows)
    return rows
  }
  async function tick(){
    if(!enabled||!configured||busy)return
    busy=true
    try{
      if(!state){
        try{state=JSON.parse(await readFile(file,'utf8'))}catch(err){if(err.code!=='ENOENT')throw err;state={}}
      }
      const end=Math.floor((now()-10000)/minute)*minute
      for(const symbol of symbols)state[symbol]??=end
      const data={}
      for(const symbol of symbols){
        if(!symbols.some(s=>state[s]<end))break
        const rows={}
        await Promise.all(Object.keys(periods).map(async frame=>{
          try{rows[frame]=await loadSeries(symbol,frame,end)}catch{status.errors[symbol]='시세 조회 실패 '+frame}
        }))
        data[symbol]=rows
      }
      for(const symbol of symbols){
        if(state[symbol]>=end)continue
        const peer=data[symbol==='BTCUSDT'?'ETHUSDT':'BTCUSDT']
        if(!peer?.['4h']||!peer['15m']||Object.keys(data[symbol]||{}).length!==6){
          status.errors[symbol]??='비교 시세 대기'
          continue
        }
        try{
          for(let t=Math.max(state[symbol]+minute,end-4*minute);t<=end;t+=minute){
            const hits=scan(data[symbol],peer,t,intervals)
            if(hits.length){
              await sendTelegram(env.TELEGRAM_BOT_TOKEN,env.TELEGRAM_CHAT_ID,message(symbol,t,hits),request)
              status.lastSent=new Date(now()).toISOString()
            }
            state[symbol]=t
            if(hits.length)await save()
          }
          delete status.errors[symbol]
        }catch{status.errors[symbol]='신호 계산 또는 전송 실패'}
      }
      await save()
      delete status.errors.state
      status.lastCheck=new Date(now()).toISOString()
    }catch{status.errors.state='상태 파일 오류'}
    finally{busy=false}
  }
  if(run&&enabled&&configured){void tick();setInterval(tick,30000).unref()}
  return {status,tick}
}
// Server snapshot of moneysweeper/turtlesoup index.html. Only closed candles are supplied.
// Swing depth 3, strict classic SMT. Keep in sync when changing dashboard rules.
const fmt=v=>v.toLocaleString('en-US',{maximumFractionDigits:8})
const side=d=>d>0?'롱':'숏'
function priceGaps(bars){
  const gaps=[]
  for(let i=2;i<bars.length;i++){
    const a=bars[i-2],b=bars[i]
    const d=b.l>a.h?1:b.h<a.l?-1:0
    if(!d)continue
    const lo=d>0?a.h:b.h,hi=d>0?b.l:a.l
    const z={i,d,lo,hi}
    for(let k=i+1;k<bars.length;k++){
      const r=bars[k]
      if(d>0?r.l<=hi:r.h>=lo)z.touch??=k
      if(d>0?r.l<=lo:r.h>=hi){z.fill=k;break}
    }
    gaps.push(z)
  }
  return gaps
}
function dailyContext(days){
  const b=days.at(-1),a=days.at(-2),range=b.h-b.l
  const both=b.h>a.h&&b.l<a.l
  const body=Math.abs(b.c-b.o),lower=Math.min(b.o,b.c)-b.l,upper=b.h-Math.max(b.o,b.c)
  const pos=range?(b.c-b.l)/range:.5
  const wick=body<=range*.35&&range>0?(lower>=range*.5&&pos>=.65?1:upper>=range*.5&&pos<=.35?-1:0):0
  const gaps=priceGaps(days),last=days.length-1
  const targets=[1,-1].map(d=>{
    const inner=gaps.filter(z=>z.touch==null&&z.d===-d).map(z=>d>0?z.lo:z.hi)
    const outer=[]
    for(let j=2;j<last-1;j++){
      const v=d>0?days[j].h:days[j].l
      if(days.slice(j-2).every((r,k)=>k===2||(d>0?r.h<v:r.l>v)))outer.push(v)
    }
    const nearest=arr=>arr.length?(d>0?Math.min(...arr):Math.max(...arr)):null
    const reaction=gaps.some(z=>z.touch===last&&z.d===d&&(d>0?b.c>z.hi:b.c<z.lo))
    return {d,inner:nearest(inner),outer:nearest(outer),reaction}
  })
  const votes=targets.filter(t=>(wick===t.d&&t.inner!=null)||(t.reaction&&t.outer!=null))
  const bias=both&&votes.length===1?votes[0].d:0
  return {both,bias,wick,pos,targets}
}


function cisdGaps(bars,n,d){
  const series=bars.map(b=>({h:d>0?b.h:-b.l,l:d>0?b.l:-b.h,c:d*b.c,o:d*b.o}))
  const zones=[],highs=[]
  let low,setup,zone
  for(let i=2*n;i<series.length;i++){
    const j=i-n,p=series[j],b=series[i],window=series.slice(j-n,i+1)
    if(window.every(r=>r===p||r.l>p.l))low={v:p.l,j}
    if(window.every(r=>r===p||r.h<p.h))highs.push(p.h)
    while(highs.length&&b.h>=highs.at(-1))highs.pop()
    if(zone&&b.l<=zone.top){
      zone.end=i
      zone.invalid=b.c<zone.base||b.l<zone.floor||b.h<zone.base
      zone.hit=!zone.invalid
      zone=null
    }
    // A lower extreme before confirmation belongs to the same sweep.
    const swept=low&&b.l<low.v?low:setup&&b.l<setup.floor?setup.low:null
    if(swept){
      if(swept===low)low=null
      let k=b.c<b.o?i:i-1
      setup=null
      if(series[k].c<series[k].o){
        while(k>0&&series[k-1].c<series[k-1].o)k--
        setup={low:swept,sweep:i,floor:b.l,high:{j:k,v:series[k].o},cisd:true}
      }
    }
    if(!setup)continue
    if(setup.breakIndex==null&&b.c>setup.high.v)setup.breakIndex=i
    // Track untested gaps in the impulse, never retroactively mark a touch.
    if(setup.pending&&b.l<=setup.pending.top)delete setup.pending
    if(i>=setup.sweep+1&&series[i-1].c>series[i-1].o&&b.l>series[i-2].h){
      setup.pending={base:series[i-2].h,top:b.l,i}
    }
    if(setup.breakIndex==null)continue
    if(setup.pending){
      const {base,top,i:formed}=setup.pending
      if(zone)zone.end=i
      zone={...setup,d,base,top,i:formed,ready:i,entry:top*d,lo:Math.min(base*d,top*d),
        hi:Math.max(base*d,top*d),target:highs.filter(v=>v>top).at(-1)}
      zones.push(zone)
      setup=null
    }else if(i>setup.breakIndex&&b.c<=b.o)setup=null
  }
  return {zones,zone,setup}
}
function findGaps(bars,n,d){
  // Mirror prices for shorts. A confirmed gap cannot trigger on its own third bar.
  const series=bars.map(b=>({h:d>0?b.h:-b.l,l:d>0?b.l:-b.h,c:d*b.c,o:d*b.o}))
  let low,high,setup,zone
  const zones=[]
  for(let i=2*n;i<series.length;i++){
    const j=i-n,p=series[j],b=series[i],window=series.slice(j-n,i+1)
    if(window.every(r=>r===p||r.l>p.l))low={v:p.l,j}
    if(window.every(r=>r===p||r.h<p.h))high={v:p.h,j}
    if(zone&&b.l<=zone.top){
      zone.end=i
      zone.invalid=b.c<zone.base||b.h<zone.base
      zone.hit=!zone.invalid
      zone=null
    }
    if(setup?.breakIndex===i-1){
      const base=series[i-2].h,top=b.l
      if(top>base){
        if(zone)zone.end=i
        zone={...setup,d,base,top,i,entry:top*d,lo:Math.min(base*d,top*d),hi:Math.max(base*d,top*d)}
        zones.push(zone)
      }
      setup=null
    }
    if(low&&b.l<low.v&&b.c>=low.v&&high&&b.c<high.v){
      setup={sweep:i,low,high,floor:b.l}
      low=null
    }
    if(setup&&!setup.breakIndex){
      if(b.c<setup.floor){setup=null;continue}
      if(high&&high.j>setup.sweep&&high.j>setup.high.j)setup.high=high
      if(b.c>setup.high.v){
        const prior=series.slice(Math.max(0,i-20),i)
        const mean=prior.reduce((s,r)=>s+Math.abs(r.c-r.o),0)/prior.length
        if(b.c-b.o>mean&&series[i-1].c<=setup.high.v)setup.breakIndex=i
        else setup=null
      }
    }
    if(high&&b.c>high.v)high=null
    if(low&&b.c<low.v)low=null
  }
  return {zones,zone,setup}
}

function analyze(bars,n){
  let high,low,trend=0,watch=null
  const events=[]
  for(let i=2*n;i<bars.length;i++){
    const b=bars[i],j=i-n,p=bars[j]
    const others=bars.slice(j-n,j).concat(bars.slice(j+1,i+1))
    if(others.every(x=>x.h<p.h)) high={j,v:p.h}
    if(others.every(x=>x.l>p.l)) low={j,v:p.l}
    const d=high&&b.c>high.v?1:low&&b.c<low.v?-1:0
    if(d){
      const level=d>0?high:low
      if(trend){
        const change=d!==trend
        events.push({i,d,...level,type:change?'CHoCH':'BOS'})
        if(change){
          const target=d>0?low:high
          watch=target?{...target,d}:null
        }
      }
      trend=d
      if(d>0)high=null
      else low=null
      if(events.at(-1)?.type==='CHoCH'&&events.at(-1).i===i)continue
    }
    if(watch){
      const {v,d}=watch
      if((b.c-v)*d<0)watch=null
      else if((b.c-v)*d>0&&(d>0?b.l<v:b.h>v)){
        events.push({...watch,i,type:'SWEEP'})
        watch=null
      }
    }
  }
  return {trend,watch,events}
}



function extreme(rows,d){return d>0?Math.min(...rows.map(b=>b.l)):Math.max(...rows.map(b=>b.h))}
function divergence(a,b){
  const ref=new Map(b.map(r=>[r.t,r]))
  const matches=a.filter(r=>ref.has(r.t)),other=matches.map(r=>ref.get(r.t))
  if(matches.length<24||matches.at(-1)!==a.at(-1)||other.at(-1)!==b.at(-1))return null
  let result={d:0,count:0},prev=0
  for(let i=matches.length-12;i<matches.length;i++){
    const diffs=[1,-1].filter(d=>{
      const swept=rows=>d*(extreme(rows.slice(i-10,i),d)-extreme([rows[i]],d))>0
      return swept(matches)!==swept(other)
    })
    const dir=diffs.length===1?diffs[0]:0
    if(dir&&dir!==prev)result={d:dir,count:result.d===dir?2:1,t:matches[i].t}
    prev=dir
  }
  return result
}
function inversions(rows){
  const flips=[]
  for(const z of priceGaps(rows)){
    if(z.fill==null)continue
    for(let i=z.fill;i<rows.length;i++){
      if(z.d>0?rows[i].c<z.lo:rows[i].c>z.hi){
        flips.push({...z,flip:i,d:-z.d})
        break
      }
    }
  }
  return flips.sort((a,b)=>a.flip-b.flip)
}
function minuteShift(rows,n){
  const signals=[]
  for(const d of [1,-1]){
    let level,watch
    for(let i=2*n;i<rows.length;i++){
      const j=i-n,b=rows[i],p=extreme([rows[j]],d)
      if(rows.slice(j-n,i+1).every((r,k)=>k===n||d*(extreme([r],d)-p)>0))level=p
      const edge=extreme([b],d)
      if((level!=null&&d*(edge-level)<0)||(watch&&d*(edge-watch.edge)<0)){
        let k=d*(b.c-b.o)<0?i:i-1
        watch=null
        if(d*(rows[k].c-rows[k].o)<0){
          while(k>0&&d*(rows[k-1].c-rows[k-1].o)<0)k--
          watch={v:rows[k].o,edge,d,k}
        }
        level=null
      }
      if(watch&&d*(b.c-watch.v)>0){
        signals.push({...watch,i,t:b.t})
        watch=null
      }
    }
  }
  return signals.sort((a,b)=>a.i-b.i)
}
function sessions(rows){
  const groups=[]
  for(const r of rows){
    const date=new Date(r.t-1),h=date.getUTCHours()
    const name=['아시아','런던','뉴욕 AM','뉴욕 PM'][Math.floor(h/6)]

    if(groups.at(-1)?.name!==name)groups.push({name,rows:[]})
    groups.at(-1).rows.push(r)
  }
  const [base,prev,now]=groups.slice(-3)
  if(groups.length<3)return {note:'세션 자료 대기'}
  const reversal=(prior,g)=>{
    const a=g.rows,o=a[0].o,c=a.at(-1).c,h=extreme(a,-1),l=extreme(a,1)
    const dirs=[1,-1].filter(d=>{
      const key=extreme(prior.rows,d)
      return d*(extreme(a,d)-key)<0&&d*(c-key)>0&&d*(c-o)>0
    })
    if(dirs.length!==1)return null
    const d=dirs[0],wick=d>0?o-l:h-o
    return {d,long:wick>=(h-l)*.4}
  }
  const last=reversal(base,prev),live=reversal(prev,now)
  if(live)return {note:now.name+' '+side(live.d)+(live.long?' 긴 꼬리 · 다음 세션 확장 관찰':' 짧은 꼬리 · 현 세션 반전 관찰')}
  if(last){
    const held=last.d*(extreme(now.rows,last.d)-extreme(prev.rows,last.d))>0
    return {note:prev.name+' 반전 → '+now.name+(held?' '+side(last.d)+' 확장 관찰':' 반전 무효')}
  }
  return {note:now.name+' 명확한 반전 없음 · 다음 세션 대기'}
}
function cyclePlan(m,peer,five,n,bias){
  if(!bias.d)return {wait:bias.gate}
  const {d,t}=bias,day=Math.floor((t-1)/86400000)*86400000
  const end=m.at(-1).t,last=five.at(-1)
  if(last.t<end||last.t>=end+900000)return {wait:'5분 동기화 대기'}
  const target=extreme(m.filter(r=>r.t>day-86400000&&r.t<=day),-d)
  const out={target,poi:d>0?'전일 저점 SMT':'전일 고점 SMT'}
  if(d*(extreme(m.filter(r=>r.t>day),-d)-target)>=0)return {...out,wait:'전일 목표 소진'}
  const pack=rows=>{
    const result=[]
    for(let i=5;i<rows.length;i++){
      if(rows[i].t%5400000)continue
      const block=rows.slice(i-5,i+1)
      if(block[5].t-block[0].t===4500000)result.push({t:block[5].t,o:block[0].o,c:block[5].c,l:extreme(block,1),h:extreme(block,-1)})
    }
    return result
  }
  const a=pack(m),b=pack(peer),pair=divergence(a,b)
  if(pair?.count!==2||pair.d!==d||pair.t<t)return {...out,wait:'90분 2단계 SMT 대기'}
  out.pair=pair.t
  const expansion=a.find(r=>r.t>pair.t&&d*(r.c-r.o)>0&&Math.abs(r.c-r.o)>=(r.h-r.l)*.5)
  if(!expansion)return {...out,wait:'90분 확장봉 대기'}
  out.expansion=expansion.t
  const gaps=rows=>priceGaps(rows).filter(z=>z.d===d&&rows[z.i].t>=expansion.t-5400000)
  const peerGaps=new Map(gaps(peer).map(z=>[peer[z.i].t,z]))
  const gap=gaps(m).reverse().find(z=>{
    const other=peerGaps.get(m[z.i].t)
    return other&&z.touch!=null&&m[z.touch].t>expansion.t&&other.touch==null&&z.fill==null
  })
  if(!gap)return {...out,wait:'15분 FVG 접촉 괴리 대기'}
  const touch=m[gap.touch].t
  out.poi='FVG '+fmt(gap.lo)+' – '+fmt(gap.hi)
  out.stop=d>0?gap.lo:gap.hi
  if(five.some(r=>r.t>touch&&d*(extreme([r],d)-out.stop)<=0))return {...out,wait:'FVG 무효'}
  const hit=minuteShift(five,n).find(x=>x.d===d&&x.t>touch&&x.edge>=gap.lo&&x.edge<=gap.hi)
  if(!hit)return {...out,wait:'5분 CISD 대기'}
  const entry=five[hit.i].c,risk=d*(entry-out.stop)
  const later=five.slice(hit.i+1)
  if(risk<=0||later.some(r=>d*(extreme([r],d)-out.stop)<=0))return {...out,wait:'FVG 무효'}
  if(five.some(r=>r.t>end&&d*(extreme([r],-d)-target)>=0))return {...out,wait:'전일 목표 소진'}
  return {...out,entry,hit:{name:'5분 CISD',t:hit.t},rr:d*(target-entry)/risk,wait:last.t===hit.t?null:'확인 이력'}
}
// Reconstruct the developing UTC day and completed hours from synchronized 15m closes.
function videoSetup(m,peer){
  const end=m.at(-1).t,day=Math.floor((end-1)/86400000)*86400000
  const pairs=new Map(peer.map(r=>[r.t,r]))
  const x=m.filter(r=>r.t>day-86400000),y=x.map(r=>pairs.get(r.t))
  if(peer.at(-1).t!==end||y.some(r=>!r)||x.length!==96+(end-day)/900000)return {gate:'15분 시각 동기화 대기'}
  const flags=[1,-1].map(d=>{
    const crossings=[x,y].map(rows=>{
      const key=extreme(rows.slice(0,96),d)
      return rows.slice(96).find(r=>d*(extreme([r],d)-key)<0)
    })
    return !!crossings[0]!==!!crossings[1]?{d,t:crossings.find(Boolean).t}:null
  }).filter(Boolean)
  if(flags.length!==1)return {gate:flags.length?'일봉 양방향 SMT 충돌':'전일 고저점 SMT 대기'}
  const {d,t}=flags[0],result={d,t,gate:'1시간 PSP 대기'}
  const [a,b]=[x,y].map(rows=>{
    const hours=[]
    for(let i=0;i+4<=rows.length;i+=4){
      const block=rows.slice(i,i+4)
      hours.push({o:block[0].o,c:block[3].c,h:extreme(block,-1),l:extreme(block,1),t:block[3].t})
    }
    return hours
  })
  for(let k=1;k<a.length-1;k++){
    const r=a[k],q=b[k]
    if(r.t<t||(r.c-r.o)*(q.c-q.o)>=0)continue
    const v=extreme([r],d)
    if(d*(extreme([a[k-1],a[k+1]],d)-v)>0&&v===extreme(x.slice(96),d))result.psp=a[k+1].t
  }
  if(!result.psp)return result
  result.gate='15분 POI 및 SMT 대기'
  for(let k=x.length-3;k<x.length;k++){
    if(x[k].t<=result.psp)continue
    const sweep=rows=>d*(extreme(rows.slice(k-10,k),d)-extreme([rows[k]],d))>0
    if(sweep(x)!==sweep(y)){result.smt=x[k].t;result.gate=''}
  }
  return result
}
function resting(rows,n,d){
  const out=[]
  for(let j=n;j<rows.length-n;j++){
    const v=extreme([rows[j]],d)
    if(rows.slice(j-n).every((r,k)=>k===n||d*(extreme([r],d)-v)>0))out.push({j,v})
  }
  return out.sort((a,b)=>d*(b.v-a.v))
}
// A remaining high must have displaced a prior low, and vice versa.
function reversePlan(h,m,peer,one,n){
  const x=m.slice(-22),y=peer.slice(-22)
  if(x.length<22||y.length!==22||x.some((r,i)=>r.t!==y[i].t||i&&r.t-x[i-1].t!==900000))return {wait:'15분 비교 시각 불일치'}
  const breaks=(rows,i,d)=>d*(extreme([rows[i]],d)-extreme(rows.slice(i-10,i),d))<0
  for(let i=21;i>=10;i--){
    const r=x[i],before=h.filter(b=>b.t<=x[i-1].t)
    if(!before.length||x[i-1].t-before.at(-1).t>=14400000)continue
    const interim=m.filter(b=>b.t>before.at(-1).t&&b.t<r.t)
    const gaps=priceGaps(before).filter(g=>g.touch==null&&!interim.some(b=>g.d>0?b.l<=g.hi:b.h>=g.lo))
    for(const d of [1,-1]){
      if(breaks(x,i,d)===breaks(y,i,d))continue
      const stop=extreme([r],d)
      const swing=qualified(before,n,d).find(p=>d*(p.v-stop)>0&&d*(r.c-p.v)>0&&!interim.some(b=>d*(extreme([b],d)-p.v)<=0))
      const gap=gaps.find(g=>g.d===d&&r.l<=g.hi&&r.h>=g.lo&&(d>0?r.c>g.lo:r.c<g.hi))
      if(!swing&&!gap)continue
      const poi=swing?'4시간 스윕 '+fmt(swing.v):'4시간 FVG '+fmt(gap.lo)+' – '+fmt(gap.hi)
      const targets=qualified(before,n,-d).map(p=>p.v).concat(gaps.filter(g=>g.d===-d).map(g=>d>0?g.lo:g.hi))
      const target=targets.filter(v=>d*(v-r.c)>0&&!interim.some(b=>d*(extreme([b],-d)-v)>=0)).sort((a,b)=>d*(a-b))[0]
      const p={d,stop,target,poi,first:r.t}
      if(target==null)return {...p,wait:'4시간 목표 없음'}
      const invalid=b=>d*(extreme([b],d)-stop)<=0||d*(extreme([b],-d)-target)>=0
      if(d*(extreme([r],-d)-target)>=0||x.slice(i+1).some(invalid)||one.some(b=>b.t>x.at(-1).t&&invalid(b)))return {...p,wait:'무효화 가격 또는 목표 도달'}
      for(let j=i+1;j<x.length;j++){
        const {t,c:entry,o}=x[j]
        if(!breaks(x,j,-d)||breaks(y,j,-d)||d*(entry-o)<=0)continue
        return {...p,hit:{name:'15분 반대편 SMT',t},entry,rr:(target-entry)/(entry-stop),wait:j===21?'':'확인 이력'}
      }
      return {...p,wait:'15분 반대편 SMT 대기'}
    }
  }
  return {wait:'4시간 관심 구간 + 첫 SMT 대기'}
}
function qualified(rows,n,d){
  const pivots=[]
  for(let i=n;i<rows.length-n;i++){
    const v=extreme([rows[i]],-d)
    if(rows.slice(i-n,i+n+1).every((r,k)=>k===n||d*(extreme([r],-d)-v)<0))pivots.push({i,v})
  }
  return resting(rows,n,d).filter(({j})=>{
    const p=pivots.findLast(p=>p.i+n<=j)
    return p&&rows.slice(j+1).some(r=>d*(r.c-p.v)>0)
  })
}
function routePlan(h,hour,m,peer,one,n){
  const end=m.at(-1).t,last=one.at(-1)
  if(hour.at(-1).t!==Math.floor(end/3600000)*3600000||h.at(-1).t!==Math.floor(end/14400000)*14400000||peer.at(-1).t!==end||last.t<end||last.t>=end+900000)return {wait:'시간봉 동기화 대기'}
  const gaps=priceGaps(h)
  let out={wait:'4시간 FVG 첫 접촉 대기'}
  for(let i=hour.length-1;i>=hour.length-4;i--){
    const r=hour[i],prev=hour[i-1]
    const z=gaps.findLast(g=>{
      const t=h[g.i].t
      if(t>=r.t||g.touch!=null&&h[g.touch].t<=prev.t)return false
      const touched=b=>g.d>0?b.l<=g.hi:b.h>=g.lo
      return touched(r)&&!hour.slice(Math.max(0,i-4),i).some(b=>b.t>t&&touched(b))
    })
    if(!z)continue
    const d=z.d,stop=extreme([r],d),key=extreme([prev],d)
    out={d,poi:'4시간 FVG '+fmt(z.lo)+' – '+fmt(z.hi),wait:'1시간 스윕 회복 대기'}
    if(d*(stop-key)>=0||d*(r.c-key)<=0||d*(r.c-(d>0?z.lo:z.hi))<=0)continue
    out.stop=stop
    out.sweep=r.t
    const after=m.filter(b=>b.t>r.t)
    const live=one.filter(b=>b.t>end)
    if([...after,...live].some(b=>d*(extreme([b],d)-stop)<=0))return {...out,wait:'1시간 스윙 무효'}
    const a=m.filter(b=>b.t>r.t-900000*11),b=peer.filter(b=>b.t>r.t-900000*11)
    let count=0,prior=false
    if(a.length!==b.length||a.some((v,k)=>v.t!==b[k].t))return {...out,wait:'SMT 동기화 대기'}
    for(let k=11;k<a.length;k++){
      const swept=rows=>d*(extreme(rows.slice(k-10,k),d)-extreme([rows[k]],d))>0
      const diff=swept(a)!==swept(b)
      if(diff&&!prior&&++count===2){out.smt=a[k].t;break}
      prior=diff
    }
    if(!out.smt)return {...out,wait:'15분 2단계 SMT 대기 · '+count+'/2'}
    const target=qualified(h.filter(b=>b.t<=r.t),n,-d)[0]?.v
    if(target==null)return {...out,wait:'유효한 4시간 외부 목표 없음'}
    out.target=target
    if([r,...after,...live].some(b=>d*(extreme([b],-d)-target)>=0))return {...out,wait:'외부 목표 소진'}
    const hit=minuteShift(one,n).find(v=>v.d===d&&v.t>out.smt)
    if(!hit)return {...out,wait:'1분 CISD 대기'}
    const entry=one[hit.i].c
    return {...out,hit:{name:'CISD',t:hit.t},entry,rr:d*(target-entry)/(d*(entry-stop)),wait:last.t===hit.t?null:'확인 이력'}
  }
  return out
}
function liquidityPlan(m,one,n,d,ready,video){
  const gaps=priceGaps(m),end=m.length-1
  const edge=r=>extreme([r],d)
  for(let j=end;j>=Math.max(n*2+1,end-2);j--){
    if(video&&m[j].t!==video.smt)continue
    const c=m[j],prior=edge(m[j-1]),stop=edge(c)
    if(d*(prior-stop)<=0||d*(c.c-prior)<=0)continue
    const swept=qualified(m.slice(0,j),n,d).find(p=>d*(p.v-stop)>0&&d*(c.c-p.v)>0)
    const gap=gaps.find(z=>z.d===d&&z.touch===j&&c.c>= (d>0?z.lo:-Infinity)&&c.c<=(d<0?z.hi:Infinity))
    if(!swept&&!gap)continue
    const stage=2+end-j
    const plan={stage,stop,poi:swept?(d>0?'SSL ':'BSL ')+fmt(swept.v):'FVG '+fmt(gap.lo)+'–'+fmt(gap.hi)}
    const after=one.filter(r=>r.t>c.t)
    if([...m.slice(j+1),...after].some(r=>d*(edge(r)-stop)<=0))return {...plan,wait:'C2 무효'}
    const pivot=one.findLast(r=>r.t>m[j-1].t&&r.t<=c.t&&edge(r)===stop)
    if(!pivot||one.at(-1).t<m[end].t)return {...plan,wait:'1분 동기화 대기'}
    let from=pivot.t
    if(stage>2){
      const closed=one.filter(r=>r.t<=m[end].t)
      const p=resting(closed,n,d).find(p=>one[p.j].t>c.t)
      if(!p)return {...plan,wait:'새 보호 스윙 대기'}
      plan.stop=p.v
      if(one.slice(closed.length).some(r=>d*(edge(r)-p.v)<=0))return {...plan,wait:"보호 스윙 무효"}
      from=one[p.j+n].t
    }
    const last=one.at(-1)
    if(last.t!==m[end].t&&last.t>=m[end].t+900000)return {...plan,wait:'15분 동기화 대기'}
    const since=Math.max(from,ready,m[end-1].t+1)
    const signals=minuteShift(one,n).filter(x=>x.d===d&&x.t>=since).map(x=>({t:x.t,name:'CISD'}))
    if(!video)for(const z of inversions(one)){
      const t=one[z.flip].t
      if(z.d===d&&t>=since&&one[z.i].t>m[j-1].t&&one[z.i].t<=from)signals.push({t,name:'IFVG'})
    }
    const hit=signals.sort((a,b)=>b.t-a.t)[0]
    if(!hit)return {...plan,wait:video?'1분 CISD 종가 대기':'1분 CISD / IFVG 대기'}
    const at=Math.max(hit.t,m[end].t)
    const entry=one.find(r=>r.t===at)
    if(!entry)return {...plan,wait:'1분 동기화 대기'}
    const target=qualified(m,n,-d).find(p=>d*(p.v-entry.c)>0)
    if(!target)return {...plan,wait:'반대편 목표 없음'}
    const reached=one.some(r=>r.t>at&&d*(extreme([r],-d)-target.v)>=0)
    const swing=resting(one.filter(r=>r.t<from),n,-d)[0]?.v
    const mss=one.some(r=>r.t>=hit.t&&r.t<=at&&d*(r.c-swing)>0)
    const risk=d*(entry.c-plan.stop)
    if(risk<=0)return {...plan,wait:'무효화 가격 이탈'}
    return {...plan,hit,at,mss,entry:entry.c,rr:d*(target.v-entry.c)/risk,target:target.v,wait:reached?'목표 도달':at<last.t?'확인 이력':null}
  }
  return {wait:'15분 POI 접촉 및 반전 대기'}
}
function aggregateClosed(rows,count,step){
  const out=[]
  for(let i=count-1;i<rows.length;i++){
    if(rows[i].t%(count*step))continue
    const group=rows.slice(i-count+1,i+1)
    if(group.some((r,k)=>r.t!==rows[i].t-(count-1-k)*step))continue
    out.push({openTime:group[0].openTime,buy:group.reduce((v,b)=>v+b.buy,0),volume:group.reduce((v,b)=>v+b.volume,0),t:rows[i].t,o:group[0].o,c:rows[i].c,h:extreme(group,-1),l:extreme(group,1)})
  }
  return out
}
function twoSided(m){
  const base=m.slice(-16,-4),recent=m.slice(-4)
  if(base.length<12)return false
  const hi=extreme(base,-1),lo=extreme(base,1),span=hi-lo
  return span>0&&extreme(recent,-1)>hi&&extreme(recent,1)<lo&&
    recent.at(-1).c>lo&&recent.at(-1).c<hi&&Math.abs(recent.at(-1).c-base.at(-1).c)<=span*.35
}
function c3Setup(m,peer,d,t){
  const a=aggregateClosed(m,6,900000),b=aggregateClosed(peer,6,900000)
  const [c1,c2]=a.slice(-2),q=b.at(-1)
  if(!c1||!q||q.t!==c2.t||c2.t<t||m.at(-1).t-c2.t>=5400000)return {wait:'90분 C2 마감 대기'}
  const key=extreme([c1],d),stop=extreme([c2],d),target=extreme([c1],-d)
  if(d*(key-stop)<=0||d*(c2.c-key)<=0||d*(target-c2.c)<=0)return {wait:'C1 범위 스윕 및 C2 회복 대기'}
  const smt=divergence(a,b)
  return {start:c2.t,stop,target,psp:(c2.c-c2.o)*(q.c-q.o)<0,pair:smt?.count===2&&smt.d===d&&smt.t===c2.t}
}
function insidePlan(m,peer,one,n,bias,c3=false){
  const end=m.at(-1).t,day=Math.floor((end-1)/86400000)*86400000
  const previous=m.filter(r=>r.t>day-86400000&&r.t<=day)
  const mother=m.filter(r=>r.t>day-172800000&&r.t<=day-86400000)
  if(previous.length!==96||mother.length!==96)return {wait:'일봉 자료 대기'}
  if(extreme(previous,1)<=extreme(mother,1)||extreme(previous,-1)>=extreme(mother,-1))return {wait:'전일 인사이드 바 미형성'}
  if(!bias.d)return {wait:bias.gate}
  const {d,t}=bias,last=one.at(-1)
  const setup=c3?c3Setup(m,peer,d,t):{}
  if(setup.wait)return {...setup,first:t}
  const target=setup.target??extreme(previous,-d)
  const out={...setup,target,first:t}
  if(last.t<end||last.t>=end+900000)return {...out,wait:'1분 동기화 대기'}
  const live=one.filter(r=>r.t>end)
  const active=[...m.filter(r=>r.t>(setup.start??day)),...live]
  if(c3&&last.t>=setup.start+5400000)return {...out,wait:'C3 종료'}
  if(c3&&active.some(r=>d*(extreme([r],d)-setup.stop)<=0))return {...out,wait:'C2 극값 이탈'}
  if(active.some(r=>d*(extreme([r],-d)-target)>=0))return {...out,wait:c3?'C1 목표 소진':'전일 목표 소진'}
  const other=priceGaps(peer).filter(z=>z.d===d)
  for(const z of priceGaps(m).reverse()){
    if(z.d!==d||m[z.i-1].t<=(setup.start??t))continue
    const bar=m[z.i-1]
    if(d*(bar.c-bar.o)<.5*(bar.h-bar.l)||bar.h===bar.l)continue
    const match=other.find(g=>peer[g.i].t===m[z.i].t)
    if(!match)continue
    const a=m[z.touch]?.t,b=peer[match.touch]?.t
    if(!!a===!!b)continue
    out.smt=a||b
    out.poi='15분 FVG '+fmt(z.lo)+' – '+fmt(z.hi)
    out.stop=d>0?z.lo:z.hi
    if(z.fill!=null||match.fill!=null||live.some(r=>d*(extreme([r],d)-out.stop)<=0))return {...out,wait:'FVG 무효'}
    if(!a&&live.some(r=>d*(extreme([r],d)-(d>0?z.hi:z.lo))<=0))return {...out,wait:'접촉 괴리 소멸'}
    if(one[0].t>out.smt)return {...out,wait:'1분 확인 범위 초과'}
    const hit=minuteShift(one,n).find(x=>x.d===d&&x.t>out.smt&&one[x.k].t>=out.smt)
    if(!hit)return {...out,wait:c3?'2분 CISD 대기':'1분 CISD 대기'}
    const entry=one[hit.i].c,risk=d*(entry-out.stop)
    if(risk<=0)return {...out,wait:'진입 범위 이탈'}
    return {...out,entry,rr:d*(target-entry)/risk,hit:{name:'CISD',t:hit.t},wait:last.t===hit.t?null:'확인 이력'}
  }
  return {...out,wait:'확장 후 15분 FVG 접촉 괴리 대기'}
}
function cleanV(rows,signal){
  if(!signal)return false
  const {k,i,d,edge,v}=signal
  const leg=rows.slice(k,i+1)
  const pivot=leg.findLastIndex(r=>extreme([r],d)===edge)
  if(pivot<0||leg.length-pivot>5)return false
  const typical=rows.slice(Math.max(0,k-14),k)
  const range=typical.reduce((sum,r)=>sum+r.h-r.l,0)/(typical.length||1)
  const turn=rows[i]
  if(d*(v-edge)<range||d*(turn.c-turn.o)<.5*(turn.h-turn.l))return false
  const path=[edge,...leg.slice(pivot).map(r=>r.c)]
  const distance=path.slice(1).reduce((sum,p,j)=>sum+Math.abs(p-path[j]),0)
  return distance>0&&d*(turn.c-edge)>=.7*distance
}
function stopGap(h,m,one,d,stop){
  if(stop==null||!d)return null
  const recent=[...m.filter(r=>r.t>h.at(-1).t),...one.filter(r=>r.t>m.at(-1).t)]
  return priceGaps(h).findLast(z=>z.d===d&&z.fill==null&&stop>=z.lo&&stop<=z.hi&&
    !recent.some(r=>d*(extreme([r],d)-(d>0?z.lo:z.hi))<=0))
}
function evaluateLiquidity(mode,n,h,h2,m,m2,one,five,hour,two,pending){
  const cycle=mode==='cycle',route=mode==='route',c3=mode==='c3'
  const execution=cycle?five:c3?(two.length>=20?two:null):one
  const a=divergence(h,h2),b=divergence(m,m2),s=minuteShift(one,n).at(-1),session=sessions(m)
  const bar=h.at(-1),body=(bar.c-bar.o)/(bar.h-bar.l||1)
  const retest=s&&one.slice(s.i+1).find(r=>r.l<=s.v&&r.h>=s.v)
  const reverse=mode==='reverse'
  const inside=c3||mode==='inside'
  const video=inside||cycle||mode==='video'?videoSetup(m,m2):null
  const strict=true
  const bias=video?video.d:strict?(a?.count===2&&b?.count===2&&a.d===b.d?a.d:0):Math.sign(body)
  const gate=c3&&!execution?"2분 자료 대기":pending? "시세 갱신 대기":inside||cycle||route||reverse?'':video?video.gate:strict&&(!a||!b)?'비교 시각 불일치':strict&&!bias?'2단계 SMT 일치 대기':body*bias<.5?'4시간 몸통 확인 대기':strict&&b.t<a.t?'15분 재확인 대기':''
  const plan=gate?{wait:gate}:reverse?reversePlan(h,m,m2,one,n):inside?insidePlan(m,m2,execution,n,video,c3):route?routePlan(h,hour,m,m2,one,n):cycle?cyclePlan(m,m2,five,n,video):liquidityPlan(m,one,n,bias,video?video.psp:Math.max(bar.t,strict?b.t:0),video)
  const d=route||reverse?plan.d:bias
  const isCisd=plan.hit?.name.includes('CISD')
  const clean=isCisd&&cleanV(execution,minuteShift(execution,n).find(x=>x.t===plan.hit.t&&x.d===d))
  if(isCisd&&!clean&&(!plan.wait||plan.wait==='확인 이력'))plan.wait='V자 반전 미충족 · 후보 제외'
  const conflict=stopGap(h,m,one,d,plan.stop)
  const chop=twoSided(m)
  if(chop&&!plan.wait)plan.wait='양방향 스윕 후 횡보 · 진입 보류'
  return {a,b,s,session,body,retest,reverse,inside,video,plan,d,isCisd,clean,conflict,chop}
}

