/*
 * Adapted from Fibonacci Golden Wave | Flux Charts, © fluxchart.
 * This Source Code Form is subject to the Mozilla Public License, v. 2.0.
 * https://mozilla.org/MPL/2.0/
 * Changes: JavaScript calculations and Canvas rendering using source defaults.
 * Swing Range 20, Use Pivots false, Golden Zone 0.5–0.618, Show Area true.
 */
const fibonacciSettings = {
  swingRange:20, ratio1:0.5, ratio2:0.618, showArea:true,
  areaColor:'#ffeb3b', areaTransparency:70,
  lineColor:'#ffeb3b', lineTransparency:80
}

function calculateFibonacci(rows, visibleCount, settings = fibonacciSettings) {
  return rows.map((row,index) => {
    const window = rows.slice(Math.max(0,index-settings.swingRange+1),index+1)
    const top = Math.max(...window.map(bar => bar.high))
    const bottom = Math.min(...window.map(bar => bar.low))
    const difference = top-bottom
    return {upper:top-difference*settings.ratio1,lower:top-difference*settings.ratio2}
  }).slice(-visibleCount)
}

function drawFibonacci(ctx, points, x, y, settings = fibonacciSettings) {
  if (!points.length) return
  ctx.save()
  ctx.setLineDash([])
  ctx.beginPath()
  points.forEach((point,index) => {
    if (index === 0) ctx.moveTo(x(index),y(point.upper))
    else ctx.lineTo(x(index),y(point.upper))
  })
  for (let index = points.length-1; index >= 0; index--) ctx.lineTo(x(index),y(points[index].lower))
  ctx.closePath()
  ctx.fillStyle = settings.areaColor
  ctx.globalAlpha = 1-settings.areaTransparency/100
  if (settings.showArea) ctx.fill()
  ctx.strokeStyle = settings.lineColor
  ctx.globalAlpha = 1-settings.lineTransparency/100
  ctx.lineWidth = 1
  for (const key of ['upper','lower']) {
    ctx.beginPath()
    points.forEach((point,index) => {
      if (index === 0) ctx.moveTo(x(index),y(point[key]))
      else ctx.lineTo(x(index),y(point[key]))
    })
    ctx.stroke()
  }
  ctx.restore()
}
