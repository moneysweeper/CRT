/*
 * Adapted from Volumized Order Blocks | Flux Charts, © fluxchart.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. A copy is available at https://mozilla.org/MPL/2.0/.
 */

const orderBlockSettings = {
  swingLength:10, zoneCount:'Low', obEndMethod:'Wick', showInvalidated:true,
  volumetricInfo:true, combine:true, maxATRMult:3.5,
  bullColor:'#089981', bearColor:'#f23646', textColor:'#ffffff80'
}
function mergeOrderBlocks(zones, lastTime) {
  const end = zone => zone.breakTime ?? lastTime
  const area = zone => (end(zone)-zone.start)*Math.abs(zone.top-zone.bottom)
  let combinations
  do {
    combinations = 0
    const outerLength = zones.length
    for (let i=0;i<outerLength;i++) {
      const first = zones[i]
      const innerLength = zones.length
      for (let j=0;j<innerLength;j++) {
        const second = zones[j]
        if (i === j || first.disabled || second.disabled || first.bullish !== second.bullish) continue
        const intersection = Math.max(0,Math.min(end(first),end(second))-Math.max(first.start,second.start))*Math.max(0,Math.min(first.top,second.top)-Math.max(first.bottom,second.bottom))
        const union = area(first)+area(second)-intersection
        if (!(intersection/union*100 > 0)) continue
        first.disabled = second.disabled = true
        zones.unshift({
          bullish:first.bullish,start:Math.min(first.start,second.start),
          top:Math.max(first.top,second.top),bottom:Math.min(first.bottom,second.bottom),
          topVolume:first.topVolume+second.topVolume,bottomVolume:first.bottomVolume+second.bottomVolume,
          obVolume:first.obVolume+second.obVolume,bbVolume:(first.bbVolume ?? 0)+(second.bbVolume ?? 0),
          breaker:first.breaker || second.breaker,
          breakTime:Math.max(first.breakTime ?? 0,second.breakTime ?? 0) || null,
          combined:true,disabled:false,renderTime:lastTime
        })
        combinations++
      }
    }
  } while (combinations > 0)
  return zones.filter(zone => !zone.disabled)
}

function calculateOrderBlocks(rows, timestamp, settings = orderBlockSettings, onCreate = null) {
  const {swingLength} = settings
  const bullish = []
  const bearish = []
  let swingType = 0
  let swingHigh
  let swingLow
  let atr = NaN
  let trSum = 0
  const startIndex = Math.max(swingLength, rows.length-1750)
  let lastTime = 0

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    if (row.closeTime >= timestamp) break
    lastTime = row.time+1
    const prior = rows[index-1]
    const trueRange = prior
      ? Math.max(row.high-row.low,Math.abs(row.high-prior.close),Math.abs(row.low-prior.close))
      : row.high-row.low
    trSum += trueRange
    if (index === 9) atr = trSum/10
    else if (index > 9) atr = (atr*9+trueRange)/10
    if (index < startIndex) continue

    const candidateIndex = index-swingLength
    const candidate = rows[candidateIndex]
    const recent = rows.slice(candidateIndex+1,index+1)
    const nextType = recent.every(bar => candidate.high > bar.high) ? 0
      : recent.every(bar => candidate.low < bar.low) ? 1 : swingType
    if (nextType !== swingType) {
      if (nextType === 0) swingHigh = {index:candidateIndex, price:candidate.high}
      else swingLow = {index:candidateIndex, price:candidate.low}
      swingType = nextType
    }

    for (const [isBull, zones, swing] of [[true,bullish,swingHigh],[false,bearish,swingLow]]) {
      for (let i = zones.length-1; i >= 0; i--) {
        const zone = zones[i]
        if (zone.breakTime === null) {
          const low = settings.obEndMethod === 'Close' ? Math.min(row.open,row.close) : row.low
          const high = settings.obEndMethod === 'Close' ? Math.max(row.open,row.close) : row.high
          if (isBull ? low < zone.bottom : high > zone.top) {
            zone.breakTime = row.time
            zone.breaker = true
            zone.bbVolume = row.volume
          }
        } else if (isBull ? row.high > zone.top : row.low < zone.bottom) {
          zones.splice(i,1)
        }
      }
      if (!swing || swing.crossed || !(isBull ? row.close > swing.price : row.close < swing.price)) continue
      swing.crossed = true
      let anchor = prior
      for (let i = index-2; i > swing.index; i--) {
        const bar = rows[i]
        if (isBull ? bar.low <= anchor.low : bar.high >= anchor.high) anchor = bar
      }
      if (!(Math.abs(anchor.high-anchor.low) <= atr*settings.maxATRMult)) continue
      const breakoutVolume = row.volume+prior.volume
      const earlierVolume = rows[index-2].volume
      zones.unshift({
        bullish:isBull, start:anchor.time, top:anchor.high, bottom:anchor.low, breakTime:null,
        formedAt:row.time,confirmedAt:row.closeTime+1,
        breaker:false,bbVolume:0,obVolume:breakoutVolume+earlierVolume,disabled:false,
        topVolume:isBull ? breakoutVolume : earlierVolume,
        bottomVolume:isBull ? earlierVolume : breakoutVolume
      })
      if (onCreate) onCreate({...zones[0]})
      if (zones.length > 30) zones.pop()
    }
  }
  const count = {One:1,Low:3,Medium:5,High:10}[settings.zoneCount] ?? 3
  let zones = [...bearish.slice(0,count).reverse(),...bullish.slice(0,count).reverse()]
    .map(zone => ({...zone,renderTime:lastTime}))
  if (settings.combine) zones = mergeOrderBlocks(zones,lastTime)
  return zones.filter(zone => settings.showInvalidated || !zone.breaker)
}

// Map time to actual candle indices, compressing nights/weekends like the price chart.
function orderBlockTimeX(time,rows,plot,step) {
  let low=0,high=rows.length
  while (low<high) {const middle=(low+high)>>1;if(rows[middle].time<=time)low=middle+1;else high=middle;}
  const index=Math.max(0,low-1),row=rows[index]
  const duration=Math.max(1,row.closeTime-row.time+1)
  const fraction=Math.max(0,Math.min(1,(time-row.time)/duration))
  if (time<rows[0].time) return plot.left+step*((time-rows[0].time)/duration+0.5)
  return plot.left+step*(index+fraction+0.5)
}

function drawOrderBlocks(ctx, zones, rows, plot, step, y, interval, formatVolume) {
  if (!rows.length) return
  const x = time => orderBlockTimeX(time,rows,plot,step)
  ctx.save()
  ctx.beginPath()
  ctx.rect(plot.left,plot.top,plot.right-plot.left,plot.bottom-plot.top)
  ctx.clip()
  for (const zone of zones) {
    const start = x(zone.start)
    const endTime = zone.breakTime ?? zone.renderTime
    const end = Math.min(plot.right,x(endTime))
    const top = y(zone.top)
    const bottom = y(zone.bottom)
    if (end <= Math.max(plot.left,start) || bottom <= plot.top || top >= plot.bottom) continue
    const width = end-start
    const height = bottom-top
    const middle = top+height/2
    const baseColor = zone.bullish ? orderBlockSettings.bullColor : orderBlockSettings.bearColor
    const baseTransparency = (1-128/255)*100
    const opacity = 1-baseTransparency*(zone.combined ? 1.1 : 1.5)/100
    ctx.fillStyle = baseColor+Math.round(opacity*255).toString(16).padStart(2,'0')
    ctx.fillRect(start,top,width,height)
    const volume = zone.obVolume
    const splitTime = zone.start+(endTime-zone.start)/3
    const split = x(splitTime)
    if (orderBlockSettings.volumetricInfo && volume > 0) {
      ctx.fillStyle = orderBlockSettings.bullColor+'80'
      ctx.fillRect(start,top,x(Math.ceil(zone.start+(splitTime-zone.start)*zone.topVolume/volume))-start,height/2)
      ctx.fillStyle = orderBlockSettings.bearColor+'80'
      ctx.fillRect(start,middle,x(Math.ceil(zone.start+(splitTime-zone.start)*zone.bottomVolume/volume))-start,height/2)
    }
    ctx.strokeStyle = orderBlockSettings.textColor
    if (orderBlockSettings.volumetricInfo) {
      ctx.beginPath()
      ctx.moveTo(split,top)
      ctx.lineTo(split,bottom)
      ctx.stroke()
      ctx.setLineDash([3,3])
      ctx.beginPath()
      ctx.moveTo(start,middle)
      ctx.lineTo(split,middle)
      ctx.stroke()
      ctx.setLineDash([])
    }
    const maxVolume = Math.max(zone.topVolume,zone.bottomVolume)
    const ratio = maxVolume ? Math.floor(Math.min(zone.topVolume,zone.bottomVolume)/maxVolume*100) : 0
    const lines = orderBlockSettings.volumetricInfo ? [formatVolume(volume)+' ('+ratio+'%)',interval+' OB'] : [interval+' OB']
    const labelLeft = Math.max(plot.left,split)
    if (height >= 13 && end-labelLeft > Math.max(...lines.map(line => ctx.measureText(line).width))+8) {
      ctx.fillStyle = orderBlockSettings.textColor
      ctx.textAlign = 'center'
      lines.forEach((line,index) => ctx.fillText(line,(end+labelLeft)/2,middle+4+(index-(lines.length-1)/2)*13))
      ctx.textAlign = 'start'
    }
  }
  ctx.restore()
}
