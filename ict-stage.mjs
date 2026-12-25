// ICT stage 5 detection from moneysweeper/CRT_Analysis aeee17c.
// Input consists exclusively of closed candles. Confirm pivots one bar later.
function scanICTShort(b){
 const entries=[]
 let high,low,s
 for(let i=2;i<b.length;i++){
  const a=b[i-2],p=b[i-1],[,,hi,lo,c]=b[i]
  const top=p[2]>a[2]&&p[2]>=hi
  const bottom=p[3]<a[3]&&p[3]<=lo
  if(top)high={i:i-1,value:p[2]}
  if(bottom)low={i:i-1,value:p[3]}

  if(s && (hi>s.stop || (s.gap && c>s.gap.upper)))s=null
  if(s?.gap){
   if(hi>=s.gap.lower && c<s.gap.lower){
    const target=b.slice(1,i-1).map((r,j)=>r[3]<b[j][3]&&r[3]<=b[j+2][3]?r[3]:Infinity).filter(v=>v<c).at(-1)
    entries.push({...s,i,price:c,target})
    s=null
   }
  }else if(s?.bos){
   // Allow the BOS candle to be the middle candle of the imbalance.
   if(hi<a[3])s.gap={lower:hi,upper:a[3],start:i-2}
   else s=null
  }else if(s?.choch){
   if(!s.lh && bottom && i-1>=s.choch)s.floor=p[3]
   if(s.floor!=null && top && p[2]<s.stop)s.lh=i-1
   if(s.lh && c<s.floor){
    s.bos=i
    if(hi<a[3])s.gap={lower:hi,upper:a[3],start:i-2}
   }
  }else if(s && c<s.protectedLow)s.choch=i

  if(high && hi>high.value){
   if(!s && low && low.i>high.i && c<high.value && c>=low.value)
    s={sweep:i,stop:hi,protectedLow:low.value}
   high=null
  }
  if(low && c<low.value)low=null
 }
 return {entries,pending:s}
}

export function scanICT(b){
 // Reflect prices so both directions share exactly the same confirmation rules.
 const short=scanICTShort(b)
 const long=scanICTShort(b.map(([t,o,h,l,c])=>[t,-o,-l,-h,-c]))
 function restore(e){
  const {gap,stop,protectedLow,floor,lh,price,target,...rest}=e
  return {...rest,long:true,stop:-stop,protectedHigh:-protectedLow,hl:lh,
   ceiling:floor==null?undefined:-floor,price:price==null?undefined:-price,
   target:target==null?undefined:-target,
   gap:gap && {start:gap.start,lower:-gap.upper,upper:-gap.lower}}
 }
 const entries=short.entries.concat(long.entries.map(restore)).sort((a,b)=>a.i-b.i)
 const pending=[short.pending,long.pending && restore(long.pending)].filter(Boolean)
 return {entries,pending}
}

