const cache = new Map();
const stocks = new Set(['005930.KS','066570.KS']);
const intervals = new Set(['1w','1d','4h','1h','30m','15m','5m']);
const providers = ['query1.finance.yahoo.com','query2.finance.yahoo.com'];
const hour = 3600000, day = 24*hour;
export function convertChart(result, interval) {
  const quotes = result.indicators.quote[0];
  const groups = new Map();
  for (let i=0;i<(result.timestamp ?? []).length;i++) {
    if (![quotes.open[i],quotes.high[i],quotes.low[i],quotes.close[i]].every(Number.isFinite)) continue;
    const timestamp = result.timestamp[i]*1000;
    const local = new Date(timestamp+9*hour);
    const date = Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate());
    let start, end;
    if (interval === '1w') {
      start = date-((local.getUTCDay()+6)%7)*day;
      end = start+4*day+6.5*hour;
    } else if (interval === '1d') {start=date;end=date+6.5*hour;}
    else {
      // Korean regular session starts at 09:00 KST (00:00 UTC).
      const duration = {'4h':4*hour,'1h':hour,'30m':hour/2,'15m':hour/4,'5m':hour/12}[interval];
      start = date+Math.floor((timestamp-date)/duration)*duration;
      end = Math.min(start+duration,date+6.5*hour);
      if (timestamp < date || timestamp >= date+6.5*hour) continue;
    }
    let bar = groups.get(start);
    if (!bar) {bar={time:start,open:quotes.open[i],high:quotes.high[i],low:quotes.low[i],close:quotes.close[i],volume:0,closeTime:end-1};groups.set(start,bar);}
    bar.high=Math.max(bar.high,quotes.high[i]);bar.low=Math.min(bar.low,quotes.low[i]);
    bar.close=quotes.close[i];bar.volume+=quotes.volume[i] ?? 0;
  }
  return [...groups.values()].sort((a,b)=>a.time-b.time);
}

async function fetchStockChart(symbol, source) {
  const query = new URLSearchParams({
    interval:source,range:source==='1d'?'10y':source==='60m'?'2y':'1mo',includePrePost:'false'
  });
  const failures = [];
  for (const provider of providers) {
    try {
      const response = await fetch('https://'+provider+'/v8/finance/chart/'+symbol+'?'+query,{
        headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(4500)
      });
      if (!response.ok) throw Error('HTTP '+response.status);
      const result = (await response.json()).chart?.result?.[0];
      if (!result?.timestamp?.length || !result.indicators?.quote?.[0]) throw Error('빈 시세 응답');
      return result;
    } catch (error) {
      failures.push(error.cause?.code ?? error.message);
    }
  }
  throw Error('Yahoo Finance 시세 조회 실패 ('+failures.join(' / ')+')');
}

export async function stockBars(symbol, interval) {
  const source = ['1d','1w'].includes(interval) ? '1d' : ['1h','4h'].includes(interval) ? '60m' : interval;
  const key = symbol+':'+source;
  let item = cache.get(key);
  if (!item || item.until<Date.now()) {
    item = {until:Date.now()+30000,promise:fetchStockChart(symbol,source)};
    cache.set(key,item);
    const pending = item;
    item.promise.catch(() => { if (cache.get(key) === pending) cache.delete(key); });
  }
  return convertChart(await item.promise,interval);
}

export async function stockResponse(url) {
  const params = url.searchParams;
  const symbol = params.get('symbol'), interval = params.get('interval');
  if (!stocks.has(symbol) || !intervals.has(interval)) return Response.json({error:'지원하지 않는 종목 또는 시간봉입니다.'},{status:400});
  const start = Number(params.get('startTime') ?? 0);
  const end = Number(params.get('endTime') ?? Date.now());
  const limit = Number(params.get('limit') ?? 100);
  if (![start,end,limit].every(Number.isFinite) || start > end || !Number.isInteger(limit) || limit < 1) {
    return Response.json({error:'조회 범위가 올바르지 않습니다.'},{status:400});
  }
  try {
    const bars = (await stockBars(symbol,interval)).filter(bar => bar.time >= start && bar.time <= end);
    return Response.json(bars.slice(-Math.min(5000,limit)),{headers:{'Access-Control-Allow-Origin':'*'}});
  } catch (error) {
    return Response.json({error:error.message},{status:502});
  }
}
