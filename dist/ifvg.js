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
              start:index,volumeIndex:index,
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
        gaps.unshift({top,bottom,bullish,inside:false,start:index-1,
          volumeIndex:index,right:index+50,lineRight:index+50})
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
  const opacity = transparency => (100-transparency)/100
  const drawZone = (zone, {color,fill,showVolume,inverted=false,lineColor,linePattern,areaTransparency,lineTransparency}) => {
    const left = x(zone.start), right = x(zone.right)
    const top = y(zone.top), bottom = y(zone.bottom), mid = y((zone.top+zone.bottom)/2)
    if (fill) {
      ctx.globalAlpha = opacity(areaTransparency)
      ctx.fillStyle = color
      ctx.fillRect(left,top,right-left,bottom-top)
    }
    ctx.globalAlpha = opacity(lineTransparency)
    ctx.strokeStyle = lineColor
    ctx.lineWidth = 1
    ctx.setLineDash(linePattern)
    ctx.beginPath()
    ctx.moveTo(left,mid)
    ctx.lineTo(x(zone.lineRight),mid)
    ctx.stroke()
    ctx.setLineDash([])
    if (!showVolume) return
    const labelRight = Math.min(right,plot.right)
    if (labelRight <= Math.max(left,plot.left)) return
    const graphWidth = (labelRight-left)/3
    const split = left+graphWidth
    const volume = volumes.get(zone.volumeIndex-1)
    const buy = volume?.up ?? 0
    const sell = Math.abs(volume?.down ?? 0)
    const total = buy+sell
    if (total > 0) {
      ctx.globalAlpha = opacity(ifvgSettings.buyVolumeTransparency)
      ctx.fillStyle = ifvgSettings.bullColor
      ctx.fillRect(left,top,graphWidth*buy/total,mid-top)
      ctx.globalAlpha = opacity(ifvgSettings.sellVolumeTransparency)
      ctx.fillStyle = ifvgSettings.bearColor
      ctx.fillRect(left,mid,graphWidth*sell/total,bottom-mid)
    }
    ctx.globalAlpha = opacity(ifvgSettings.dividerTransparency)
    ctx.strokeStyle = '#000000'
    ctx.beginPath()
    ctx.moveTo(split,top)
    ctx.lineTo(split,bottom)
    ctx.stroke()
    ctx.globalAlpha = opacity(ifvgSettings.textTransparency)
    ctx.fillStyle = foreground
    ctx.font = textSize+'px system-ui, sans-serif'
    const labelLeft = Math.max(plot.left,split)
    const labelTop = Math.max(top,plot.top)
    const labelBottom = Math.min(bottom,plot.bottom)
    const lineHeight = textSize+3
    const greater = Math.max(buy,sell)
    const percent = greater ? Math.floor(Math.min(buy,sell)/greater*100) : 0
    const summary = formatVolume(greater)+' ('+percent+'%)'
    const name = inverted ? 'iFVG' : 'FVG'
    const nameColor = inverted ? ifvgSettings.bearColor : foreground
    const nameOpacity = opacity(inverted ? ifvgSettings.inversionTextTransparency : ifvgSettings.textTransparency)
    const labelHeight = labelBottom-labelTop
    const labelWidth = labelRight-labelLeft-8
    if (labelHeight < lineHeight || ctx.measureText(name).width > labelWidth) return
    const centerX = (labelLeft+labelRight)/2
    const centerY = (labelTop+labelBottom)/2
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const summaryWidth = ctx.measureText(summary).width
    if (volume && labelHeight >= 2*lineHeight && summaryWidth <= labelWidth) {
      ctx.fillText(summary,centerX,centerY-lineHeight/2)
      ctx.globalAlpha = nameOpacity
      ctx.fillStyle = nameColor
      ctx.fillText(name,centerX,centerY+lineHeight/2)
      return
    }
    const prefixWidth = ctx.measureText(summary+' ').width
    const nameWidth = ctx.measureText(name).width
    if (volume && prefixWidth+nameWidth <= labelWidth) {
      ctx.fillText(summary,centerX+(summaryWidth-prefixWidth-nameWidth)/2,centerY)
      ctx.globalAlpha = nameOpacity
      ctx.fillStyle = nameColor
      ctx.fillText(name,centerX+prefixWidth/2,centerY)
      return
    }
    ctx.globalAlpha = nameOpacity
    ctx.fillStyle = nameColor
    ctx.fillText(name,centerX,centerY)
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(plot.left,plot.top,plot.right-plot.left,plot.bottom-plot.top)
  ctx.clip()
  for (const zone of [...gaps].reverse()) {
    drawZone(zone,{color:ifvgSettings.gapColor,fill:ifvgSettings.showGapZone,showVolume:true,
      lineColor:ifvgSettings.gapMidlineColor,linePattern:linePatterns[ifvgSettings.gapMidlineStyle],
      areaTransparency:ifvgSettings.gapTransparency,lineTransparency:ifvgSettings.gapMidlineTransparency})
  }
  for (const zone of [...inversions].reverse()) {
    drawZone(zone.original,{color:ifvgSettings.originalZoneColor,fill:ifvgSettings.showGapZone,showVolume:false,
      lineColor:ifvgSettings.originalMidlineColor,linePattern:linePatterns[ifvgSettings.originalMidlineStyle],
      areaTransparency:ifvgSettings.originalZoneTransparency,lineTransparency:ifvgSettings.originalMidlineTransparency})
    drawZone(zone,{color:zone.bullish ? ifvgSettings.bullColor : ifvgSettings.bearColor,fill:true,showVolume:true,
      inverted:true,lineColor:ifvgSettings.bearColor,linePattern:linePatterns.solid,
      areaTransparency:zone.bullish ? ifvgSettings.bullZoneTransparency : ifvgSettings.bearZoneTransparency,
      lineTransparency:ifvgSettings.inversionMidlineTransparency})
  }
  ctx.font = '12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  for (const signal of signals) {
    ctx.globalAlpha = opacity(signal.inverted ? ifvgSettings.inversionSignalTransparency : ifvgSettings.gapSignalTransparency)
    ctx.fillStyle = !signal.inverted ? foreground : signal.bullish ? ifvgSettings.bullColor : ifvgSettings.bearColor
    ctx.textBaseline = signal.bullish ? 'top' : 'bottom'
    ctx.fillText(signal.bullish ? (signal.inverted ? '▲' : '△') : (signal.inverted ? '▼' : '▽'),x(signal.index),y(signal.price))
  }
  ctx.restore()
}
