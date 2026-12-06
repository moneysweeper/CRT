// Adapted from Inversion Fair Value Gap Signals [AlgoAlpha] © AlgoAlpha.
// This Source Code Form is subject to the Mozilla Public License, v. 2.0.
// https://mozilla.org/MPL/2.0/

function calculateInversionGaps(candles, settings) {
  const gaps = []
  const inversions = []
  const signals = []
  const events = []
  let trueRangeSum = 0
  let atr

  for (let index = 0; index < candles.length; index++) {
    const candle = candles[index]
    const prior = candles[index-1]
    const range = prior ? Math.max(candle.high-candle.low,Math.abs(candle.high-prior.close),Math.abs(candle.low-prior.close)) : candle.high-candle.low
    if (index < 150) trueRangeSum += range
    if (index === 149) atr = trueRangeSum/150
    if (index >= 150) atr = (atr*149+range)/150
    if (atr === undefined) continue
    const threshold = atr*0.3
    const flags = new Set()
    const direction = zone => zone.bullish ? 'Bullish' : 'Bearish'
    for (const zones of [gaps,inversions]) {
      const inverted = zones === inversions
      const name = inverted ? 'IFVG' : 'FVG'
      for (let position = zones.length-1; position >= 0; position--) {
        const zone = zones[position]
        const done = zone.bullish ? candle.close <= zone.bottom : candle.close >= zone.top
        if (done) {
          flags.add(direction(zone)+' '+name+' Mitigated')
          zones.splice(position,1)
          if (!inverted) {
            const inversion = {
              top:zone.top,bottom:zone.bottom,bullish:!zone.bullish,inside:false,
              start:index,volumeStart:index-1,volumeIndex:index,volumeInitialRight:index,
              right:index+50,lineRight:index+50,original:{...zone,right:index}
            }
            inversions.unshift(inversion)
            flags.add(direction(inversion)+' IFVG Created')
          }
          continue
        }
        const inside = candle.close >= zone.bottom && candle.close <= zone.top
        if (zone.inside && !inside) flags.add(direction(zone)+' '+name+' Rejection')
        zone.inside = inside
        if (index-zone.start > settings.maxBoxAge) {
          zones.splice(position,1)
          continue
        }
        zone.right = index+50
        zone.lineRight = zone.right
        zone.volumeInitialRight = null
      }
    }
    const earlier = candles[index-2]
    const bullish = settings.showBull && candle.low-earlier.high > threshold
    const bearish = settings.showBear && earlier.low-candle.high > threshold
    if (bullish || bearish) {
      const top = bullish ? candle.low : earlier.low
      const bottom = bullish ? earlier.high : candle.high
      flags.add((bullish ? 'Bullish' : 'Bearish')+' FVG')
      if (!settings.preventOverlap || ![...gaps,...inversions].some(zone => top > zone.bottom && bottom < zone.top)) {
        gaps.unshift({top,bottom,bullish,inside:false,start:index-1,volumeStart:index-1,
          volumeIndex:index,volumeInitialRight:index,right:index+50,lineRight:index+50})
      }
    }

    for (const [title,bullishSignal,inverted] of [
      ['Bullish FVG Rejection',true,false],['Bearish FVG Rejection',false,false],
      ['Bullish IFVG Rejection',true,true],['Bearish IFVG Rejection',false,true]
    ]) {
      if (!flags.has(title)) continue
      signals.push({index,bullish:bullishSignal,inverted,price:bullishSignal ? candle.low-threshold : candle.high+threshold})
    }
    for (const title of flags) events.push({title,time:candle.time,closeTime:candle.closeTime})
  }
  return {candles,gaps,inversions,signals:signals.slice(-50),events}
}

// TradingView's intrabar rule compares the body first, then the prior
// intrabar close, and carries forward polarity when both are unchanged.
function splitIfvgVolume(intrabars, start = -Infinity) {
  let up = 0, down = 0, polarity = false
  for (let index = 0; index < intrabars.length; index++) {
    const {open,close,volume} = intrabars[index]
    const previous = intrabars[index-1]?.close
    if (close !== open) polarity = close > open
    else if (previous !== undefined && close !== previous) polarity = close > previous
    if (intrabars[index].time < start) continue
    if (polarity) up += volume
    else down -= volume
  }
  return {up,down}
}

function drawInversionGaps(ctx, result, plot, step, y, foreground) {
  if (!result) return
  const {gaps,inversions,signals,visibleStart,volumes} = result
  const x = index => plot.left+step*(index-visibleStart+0.5)
  const textSize = {Auto:10,Tiny:9,Small:10,Medium:12,Large:14}[ifvgSettings.textSize]
  const linePatterns = {solid:[],dashed:[5,4],dotted:[1,3]}
  const drawZone = (zone, color, fill, showVolume, lineColor = color, linePattern = linePatterns.dashed) => {
    const left = x(zone.start), right = x(zone.right)
    const top = y(zone.top), bottom = y(zone.bottom), mid = y((zone.top+zone.bottom)/2)
    if (fill) {
      ctx.globalAlpha = 0.1
      ctx.fillStyle = color
      ctx.fillRect(left,top,right-left,bottom-top)
      ctx.globalAlpha = 0.05
      ctx.strokeStyle = color
      ctx.strokeRect(left,top,right-left,bottom-top)
    }
    ctx.globalAlpha = 1
    ctx.strokeStyle = lineColor
    ctx.lineWidth = 1
    ctx.setLineDash(linePattern)
    ctx.beginPath()
    ctx.moveTo(left,mid)
    ctx.lineTo(x(zone.lineRight),mid)
    ctx.stroke()
    ctx.setLineDash([])
    if (!showVolume) return
    const recent = volumes.get(zone.volumeIndex-1)
    const earlier = volumes.get(zone.volumeIndex-2)
    if (!recent) return
    const ratio = earlier ? recent.up/Math.max(Math.abs(earlier.down),0.0000001) : null
    const midIndex = Math.trunc((zone.start+zone.right)/2)
    const extent = midIndex-zone.start
    const bullRight = zone.volumeInitialRight ?? (ratio === null ? null : Math.trunc(zone.start+extent*Math.min(1,ratio)))
    const bearRight = zone.volumeInitialRight ?? (ratio === null ? null : Math.trunc(zone.start+extent*Math.min(1,1/ratio)))
    const start = x(zone.volumeStart)
    for (const [end,areaTop,areaBottom,areaColor] of [
      [bullRight,top,mid,ifvgSettings.bullColor],[bearRight,mid,bottom,ifvgSettings.bearColor]
    ]) {
      if (end === null) continue
      const width = x(end)-start
      ctx.globalAlpha = 0.3
      ctx.fillStyle = areaColor
      ctx.fillRect(start,areaTop,width,areaBottom-areaTop)
      ctx.globalAlpha = 0.1
      ctx.strokeStyle = areaColor
      ctx.strokeRect(start,areaTop,width,areaBottom-areaTop)
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = foreground
    ctx.font = textSize+'px system-ui, sans-serif'
    const labelRight = Math.min(right,plot.right)
    const labelLeft = Math.max(plot.left,left+(labelRight-left)/3)
    const labelTop = Math.max(top,plot.top)
    const labelBottom = Math.min(bottom,plot.bottom)
    const lineHeight = textSize+3
    const buy = '매수 '+formatVolume(recent.up)
    const sell = '매도 '+formatVolume(Math.abs(recent.down))
    const lines = labelBottom-labelTop >= 2*lineHeight ? [buy,sell] : [buy+'  ·  '+sell]
    if (labelBottom-labelTop < lineHeight || labelRight-labelLeft <= Math.max(...lines.map(line => ctx.measureText(line).width))+8) return
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    lines.forEach((line,index) => ctx.fillText(line,(labelLeft+labelRight)/2,
      (labelTop+labelBottom)/2+(index-(lines.length-1)/2)*lineHeight))
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(plot.left,plot.top,plot.right-plot.left,plot.bottom-plot.top)
  ctx.clip()
  for (const zone of [...gaps].reverse()) drawZone(zone,foreground,ifvgSettings.showGapZone,true)
  for (const zone of [...inversions].reverse()) {
    drawZone(zone.original,ifvgSettings.originalZoneColor,ifvgSettings.showGapZone,false,
      ifvgSettings.originalMidlineColor,linePatterns[ifvgSettings.originalMidlineStyle])
    drawZone(zone,zone.bullish ? ifvgSettings.bullColor : ifvgSettings.bearColor,true,true)
  }
  ctx.font = '12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  for (const signal of signals) {
    ctx.globalAlpha = signal.inverted ? 0.7 : 0.5
    ctx.fillStyle = !signal.inverted ? foreground : signal.bullish ? ifvgSettings.bullColor : ifvgSettings.bearColor
    ctx.textBaseline = signal.bullish ? 'top' : 'bottom'
    ctx.fillText(signal.bullish ? (signal.inverted ? '▲' : '△') : (signal.inverted ? '▼' : '▽'),x(signal.index),y(signal.price))
  }
  ctx.restore()
}
