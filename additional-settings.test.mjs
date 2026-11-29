import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.style={};this.dataset={};this.attributes={};this.value='';this.checked=false;}
  append(...nodes){this.children.push(...nodes);}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,fn){this.listeners[k]=fn;}
  showModal(){this.open=true;}
  close(){this.open=false;}
  focus(){}
  get valueAsNumber(){return Number(this.value);}
}
const body=new Element('body'),triggers=Object.fromEntries(['macd','rsi','cci','ict','extended-ob'].map(key=>[key,new Element('span')]));
const storage=new Map();let reloads=0;
const ctx=vm.createContext({
  document:{createElement:tag=>new Element(tag),body,querySelector:selector=>triggers[selector.match(/"([^"]+)"/)[1]]},
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},status:{textContent:''},
  fibonacciPaletteColors:['#112233','#ffffff'],positionPaletteSwatch(){},load(){reloads++;}
});
for(const name of ['order-block','oscillators','cci','vwap','ict-concepts','fibonacci','rsi-optimized','settings-panels']) {
  const code=fs.readFileSync(new URL('./dist/'+name+'.js',import.meta.url),'utf8');new vm.Script(code);vm.runInContext(code,ctx);
}
const html=fs.readFileSync(new URL('./dist/index.html',import.meta.url),'utf8');
for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
vm.runInContext(html.slice(html.indexOf('// Persist chart-only preferences'),html.indexOf('const updated =')),ctx);
vm.runInContext('initializeAdditionalSettingsPanels()',ctx);
assert.equal(body.children.length,5);
for(const key of ['macd','rsi','cci','ict','extended-ob']) {
  triggers[key].listeners.click({preventDefault(){}});
  const dialog=body.children.find(node=>node.id==='settings-'+key);
  assert.equal(dialog.open,true);
  const form=dialog.children[1];
  const fields=form.children.filter(node=>node.className==='fib-field');
  const color=fields.find(node=>node.children[1]?.type==='hidden');
  color.children[2].listeners.click();
  const palette=form.children.find(node=>node.id===color.children[2].attributes['aria-controls']);
  palette.children[0].listeners.click();
  const number=fields.find(node=>node.children[1]?.type==='number');number.children[1].value=key==='ict'?6:20;
  const checkbox=fields.find(node=>node.children[1]?.type==='checkbox');checkbox.children[1].checked=false;
  form.listeners.submit({preventDefault(){}});
  assert.equal(dialog.open,false);
  const saved=JSON.parse(storage.get('crt-indicator-'+key+'-v1'));assert(Object.values(saved).includes('#112233'));
  triggers[key].listeners.click({preventDefault(){}});
  assert.equal(color.children[1].value,'#112233');
  assert.equal(number.children[1].value,key==='ict'?6:20);
  const before=storage.get('crt-indicator-'+key+'-v1');number.children[1].value=30;
  form.children.at(-1).children[0].listeners.click();assert.equal(storage.get('crt-indicator-'+key+'-v1'),before);
}
assert.equal(reloads,5);
vm.runInContext("rsiSettings.length=14;cciSettings.length=20;ictSettings.structureLength=5;extendedOrderBlockSettings.swingLength=10;restoreIndicatorPreferences()",ctx);
assert.equal(vm.runInContext('rsiSettings.length',ctx),20);assert.equal(vm.runInContext('ictSettings.structureLength',ctx),6);assert.equal(vm.runInContext('extendedOrderBlockSettings.swingLength',ctx),20);
const rows=Array.from({length:150},(_,i)=>({time:i*3600000,closeTime:(i+1)*3600000-1,open:100+Math.sin(i*.2),close:100+Math.sin(i*.3)*10,high:115+Math.sin(i*.3)*10,low:85+Math.sin(i*.3)*10,volume:100+i}));ctx.rows=rows;
const before=vm.runInContext('calculateCci(rows,1)[0].cci',ctx);vm.runInContext('cciSettings.length=7;cciSettings.source="close"',ctx);assert.notEqual(vm.runInContext('calculateCci(rows,1)[0].cci',ctx),before);
assert.equal(vm.runInContext('calculateOscillators(rows,10).length',ctx),10);
assert(vm.runInContext('calculateIctConcepts(rows).blocks.length<=ictSettings.obCount*2',ctx));
ctx.linear=Array.from({length:40},(_,i)=>({open:i+1,close:i+1,high:i+2,low:i}));
vm.runInContext("Object.assign(macdSettings,{fastLength:3,slowLength:5,signalLength:2,source:'close',maType:'SMA',signalType:'SMA'})",ctx);
const sma=JSON.parse(vm.runInContext('JSON.stringify(calculateOscillators(linear,1)[0])',ctx));
assert.equal(sma.macd,1);assert.equal(sma.signal,1);assert.equal(sma.histogram,0);
assert(html.indexOf('id="macd-toggle"')<html.indexOf('id="rsi-toggle"'));
assert(html.includes('id="macd-toggle" type="checkbox" checked'));
assert.equal(vm.runInContext("indicatorPreferences.macd.settings.bullColor",ctx),'#112233');
console.log('Passed 5 dialogs, MACD default selection and ordering, palette apply, cancel, persistence, independent extension settings and SMA MACD calculations.');
