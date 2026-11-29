const rsiSettings = {length:14,source:'close',lower:30,upper:70,width:1.4,bullColor:'#c52636',bearColor:'#2962ff',bullFill:'#ffe4e6',bearFill:'#dbeafe',upperFill:'#fda4af',lowerFill:'#93c5fd',showFill:true}
const macdSettings = {fastLength:12,slowLength:26,signalLength:9,source:'close',maType:'EMA',signalType:'EMA',width:1.4,signalWidth:1.4,bullColor:'#c52636',bearColor:'#2962ff',signalColor:'#000000',positiveHistogram:'#76c8b9',negativeHistogram:'#f1a1a6',bullFill:'#ffe4e6',bearFill:'#dbeafe',showFill:true,showHistogram:true}
function indicatorPrice(row,source) {
  return source === 'hlc3' ? (row.high+row.low+row.close)/3 : source === 'hl2' ? (row.high+row.low)/2 : source === 'ohlc4' ? (row.open+row.high+row.low+row.close)/4 : row[source]
}
function exponentialAverage(values, length) {
  let average = null
  let sum = 0
  let count = 0
  const weight = 2/(length+1)
  return values.map(value => {
    if (value === null) return null
    if (average !== null) {
      average += (value-average)*weight
    } else {
      sum += value
      count++
      if (count === length) average = sum/length
    }
    return average
  })
}

function relativeStrength(closes, length) {
  let gain = 0
  let loss = 0
  return closes.map((close,index) => {
    if (index === 0) return null
    const difference = close-closes[index-1]
    const up = Math.max(0,difference)
    const down = Math.max(0,-difference)
    if (index <= length) {
      gain += up/length
      loss += down/length
    } else {
      gain += (up-gain)/length
      loss += (down-loss)/length
    }
    if (index < length) return null
    return gain+loss > 0 ? 100*gain/(gain+loss) : 50
  })
}

function oscillatorAverage(values,length,type) {
  if (type === 'EMA') return exponentialAverage(values,length)
  const window=[]
  let sum=0
  return values.map(value=>{
    if(value===null)return null
    window.push(value);sum+=value
    if(window.length>length)sum-=window.shift()
    return window.length===length?sum/length:null
  })
}
function calculateOscillators(history, visibleCount) {
  const closes = history.map(row => indicatorPrice(row,macdSettings.source))
  const fast = oscillatorAverage(closes,macdSettings.fastLength,macdSettings.maType)
  const slow = oscillatorAverage(closes,macdSettings.slowLength,macdSettings.maType)
  const macd = slow.map((value,index) => value === null || fast[index] === null ? null : fast[index]-value)
  const signal = oscillatorAverage(macd,macdSettings.signalLength,macdSettings.signalType)
  const rsi = relativeStrength(history.map(row=>indicatorPrice(row,rsiSettings.source)),rsiSettings.length)
  return macd.map((value,index) => ({
    macd:value, signal:signal[index], rsi:rsi[index],
    histogram:signal[index] === null ? null : value-signal[index]
  })).slice(-visibleCount)
}

function strokeOscillator(ctx, values, x, y, color, key,width=1.4) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  let connected = false
  values.forEach((value,index) => {
    if (value[key] === null) {
      connected = false
      return
    }
    if (connected) ctx.lineTo(x(index),y(value[key]))
    else ctx.moveTo(x(index),y(value[key]))
    connected = true
  })
  ctx.stroke()
}

function strokeComparedOscillator(ctx, values, x, y, key, reference,style={bullColor:'#c52636',bearColor:'#2962ff',width:1.4}) {
  for (const [above,color] of [[true,style.bullColor],[false,style.bearColor]]) {
    ctx.strokeStyle = color
    ctx.lineWidth = style.width
    ctx.beginPath()
    for (let index = 1; index < values.length; index++) {
      const previous = values[index-1]
      const current = values[index]
      if (previous[key] === null || current[key] === null) continue
      const before = previous[key]-(reference(previous) ?? previous[key])
      const after = current[key]-(reference(current) ?? current[key])
      const startsAbove = before > 0
      const endsAbove = after > 0
      if (startsAbove !== above && endsAbove !== above) continue
      const startX = x(index-1)
      const endX = x(index)
      const startY = y(previous[key])
      const endY = y(current[key])
      if (startsAbove === endsAbove) {
        ctx.moveTo(startX,startY)
        ctx.lineTo(endX,endY)
        continue
      }
      const fraction = before/(before-after)
      const crossX = startX+(endX-startX)*fraction
      const crossY = startY+(endY-startY)*fraction
      ctx.moveTo(startsAbove === above ? startX : crossX,startsAbove === above ? startY : crossY)
      ctx.lineTo(endsAbove === above ? endX : crossX,endsAbove === above ? endY : crossY)
    }
    ctx.stroke()
  }
}

function fillRsiArea(ctx, values, x, y, left, right) {
  if (!rsiSettings.showFill) return
  const start = values.findIndex(value => value.rsi !== null)
  if (start < 0 || start === values.length-1) return
  const middle = y(50)
  const bands = [
    [rsiSettings.upper,100,rsiSettings.upperFill], [50,rsiSettings.upper,rsiSettings.bullFill],
    [rsiSettings.lower,50,rsiSettings.bearFill], [0,rsiSettings.lower,rsiSettings.lowerFill]
  ]
  for (const [min,max,color] of bands) {
    const top = y(max)
    const bottom = y(min)
    ctx.save()
    ctx.beginPath()
    ctx.rect(left,top,right-left,bottom-top)
    ctx.clip()
    ctx.beginPath()
    ctx.moveTo(x(start),middle)
    for (let index = start; index < values.length; index++) {
      ctx.lineTo(x(index),y(values[index].rsi))
    }
    ctx.lineTo(x(values.length-1),middle)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
    ctx.restore()
  }
}

function fillMacdArea(ctx, values, x, y, top, bottom) {
  if (!macdSettings.showFill) return
  const start = values.findIndex(value => value.signal !== null)
  const end = values.length-1
  if (start < 0 || start === end) return
  for (const [edge,color] of [[top,macdSettings.bullFill],[bottom,macdSettings.bearFill]]) {
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(x(start),edge)
    for (let index = start; index <= end; index++) {
      ctx.lineTo(x(index),y(values[index].signal))
    }
    ctx.lineTo(x(end),edge)
    ctx.closePath()
    ctx.clip()
    ctx.beginPath()
    ctx.moveTo(x(start),y(values[start].macd))
    for (let index = start+1; index <= end; index++) {
      ctx.lineTo(x(index),y(values[index].macd))
    }
    for (let index = end; index >= start; index--) {
      ctx.lineTo(x(index),y(values[index].signal))
    }
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
    ctx.restore()
  }
}

function drawOscillators(panel) {
  drawCci(panel)
  const {oscillators,oscillatorCanvases,plot,hover} = panel
  const index = Math.max(0,Math.min(oscillators.length-1,hover ?? oscillators.length-1))
  const current = oscillators[index]
  const format = value => value == null ? '—' : Number(value.toPrecision(5)).toLocaleString('en-US',{maximumFractionDigits:8})
  const macdValues = oscillators.flatMap(row => [row.macd,row.signal,row.histogram]).filter(value => value !== null)
  const low = Math.min(0,...macdValues)
  const high = Math.max(0,...macdValues)
  const padding = (high-low)*0.08 || 0.001
  const panes = [
    {title:'MACD ('+[macdSettings.fastLength,macdSettings.slowLength,macdSettings.signalLength].join(', ')+')', min:low-padding, max:high+padding, guides:[0],
      lines:[['macd',null,'MACD'],['signal',macdSettings.signalColor,'시그널'],['histogram',null,'히스토그램']]},
    {title:'RSI ('+rsiSettings.length+')', min:0, max:100, guides:[rsiSettings.lower,50,rsiSettings.upper],lines:[['rsi',null,'RSI']]}
  ]

  oscillatorCanvases.forEach((canvas,paneIndex) => {
    canvas.hidden = paneIndex === 0 ? (typeof macdToggle !== 'undefined' && !macdToggle.checked) : !rsiToggle.checked
    canvas.setAttribute('aria-label',panes[paneIndex].title)
    if (canvas.hidden) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(width*dpr)
    canvas.height = Math.round(height*dpr)
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr,dpr)
    ctx.font = '11px system-ui, sans-serif'
    const pane = panes[paneIndex]
    const isRsi = paneIndex === 1
    ctx.fillStyle = '#263347'
    if (!current) ctx.fillText(pane.title,12,16)
    if (!current || !plot) return

    const top = 44
    const bottom = height-12
    const x = i => plot.left+plot.step*(i+0.5)
    const right = plot.left+plot.step*oscillators.length
    const y = value => bottom-(value-pane.min)/(pane.max-pane.min)*(bottom-top)
    if (isRsi) fillRsiArea(ctx,oscillators,x,y,plot.left,right)
    else fillMacdArea(ctx,oscillators,x,y,top,bottom)
    for (const level of pane.guides) {
      const isRsiMidline = isRsi && level === 50
      ctx.strokeStyle = isRsiMidline ? '#000' : '#d5dae1'
      ctx.setLineDash(isRsi ? [] : [3,3])
      ctx.beginPath()
      ctx.moveTo(plot.left,y(level))
      ctx.lineTo(right,y(level))
      ctx.stroke()
      ctx.fillStyle = '#506075'
      if (plot.showPriceLabels) {
        ctx.fillText(String(level),right+7,y(level)+4)
      } else {
        ctx.textAlign = 'right'
        ctx.fillText(String(level),right-3,y(level)-3)
        ctx.textAlign = 'start'
      }
    }
    ctx.setLineDash([])
    if (!isRsi && macdSettings.showHistogram) {
      const barWidth = Math.max(1,Math.min(15,plot.step*0.7))
      const baseline = y(0)
      oscillators.forEach(({histogram},i) => {
        if (histogram === null || histogram === 0) return
        const level = y(histogram)
        ctx.fillStyle = histogram >= 0 ? macdSettings.positiveHistogram : macdSettings.negativeHistogram
        ctx.fillRect(x(i)-barWidth/2,Math.min(baseline,level),barWidth,Math.abs(baseline-level))
      })
    }
    for (const [key,color] of pane.lines) {
      if (key === 'macd') strokeComparedOscillator(ctx,oscillators,x,y,key,row => row.signal,macdSettings)
      else if (key === 'rsi') strokeComparedOscillator(ctx,oscillators,x,y,key,() => 50,rsiSettings)
      else if (color) strokeOscillator(ctx,oscillators,x,y,color,key,macdSettings.signalWidth)
    }
    if (hover !== null) {
      ctx.strokeStyle = '#818794'
      ctx.lineWidth = 1
      ctx.setLineDash([4,4])
      ctx.beginPath()
      ctx.moveTo(x(index),top)
      ctx.lineTo(x(index),bottom)
      ctx.stroke()
    }
    const fragments = isRsi
      ? [
        [pane.title+' ','#506075'],
        [format(current.rsi),current.rsi === null ? '#506075' : current.rsi > 50 ? rsiSettings.bullColor : current.rsi < 50 ? rsiSettings.bearColor : '#506075']
      ]
      : [
        [pane.title+' ','#506075'],
        [format(current.macd),current.macd === null || current.signal === null ? '#506075' : current.macd > current.signal ? macdSettings.bullColor : macdSettings.bearColor],
        ['   시그널 '+format(current.signal),macdSettings.signalColor],
        ['   히스토그램 ','#506075'],
        [format(current.histogram),current.histogram === null ? '#506075' : current.histogram >= 0 ? macdSettings.positiveHistogram : macdSettings.negativeHistogram]
      ]
    const textWidth = fragments.reduce((sum,[text]) => sum+ctx.measureText(text).width,0)
    ctx.save()
    ctx.translate(12,16)
    ctx.scale(Math.min(1,(width-24)/Math.max(1,textWidth)),1)
    let textX = 0
    for (const [text,color] of fragments) {
      ctx.fillStyle = color
      ctx.fillText(text,textX,0)
      textX += ctx.measureText(text).width
    }
    ctx.restore()
  })
}
