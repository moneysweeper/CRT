// Browser-only settings. Telegram monitoring keeps its server environment settings.
const settingColor=(key,label)=>({key,label,type:'color'})
const settingNumber=(key,label,min,max,step=1)=>({key,label,type:'number',min,max,step})
const settingBoolean=(key,label)=>({key,label,type:'boolean'})
const settingSelect=(key,label,choices)=>({key,label,type:'select',choices})
const settingTransparency=(key,label)=>settingNumber(key,label+' 투명도 (%)',0,100)
const lineStyleChoices=[['solid','실선'],['dashed','파선'],['dotted','점선']]
const settingPriceChoices=[['close','종가'],['open','시가'],['high','고가'],['low','저가'],['hlc3','HLC3'],['hl2','HL2'],['ohlc4','OHLC4']]
const oscillatorColorFields=[settingColor('bullColor','상승 지표선 색상'),settingColor('bearColor','하락 지표선 색상'),settingColor('bullFill','상승 영역 색상'),settingColor('bearFill','하락 영역 색상'),settingColor('upperFill','상단 초과 영역 색상'),settingColor('lowerFill','하단 미만 영역 색상')]
const ifvgSettings={
  maxBoxAge:1000,lowerTimeframe:'5m',preventOverlap:true,showBull:true,showBear:true,
  showGapZone:true,textSize:'Tiny',bullColor:'#00ffbb',bearColor:'#ff1100',
  gapColor:'#434b58',gapTransparency:90,gapMidlineColor:'#434b58',gapMidlineStyle:'dashed',gapMidlineTransparency:0,
  originalZoneColor:'#434b58',originalZoneTransparency:90,
  originalMidlineColor:'#434b58',originalMidlineStyle:'dashed',originalMidlineTransparency:0,
  bullZoneTransparency:90,bearZoneTransparency:90,inversionMidlineTransparency:0,
  buyVolumeTransparency:50,sellVolumeTransparency:50,dividerTransparency:0,
  textTransparency:0,inversionTextTransparency:0,gapSignalTransparency:50,inversionSignalTransparency:30
}
const ifvgTimeframes = {'1m':1,'3m':3,'5m':5,'15m':15,'30m':30,'1h':60,'4h':240,'1d':1440,'1w':10080}
const additionalSettingsPanels={
  ifvg:{title:'iFVG 설정',settings:ifvgSettings,fields:[
    settingNumber('maxBoxAge','영역 만료 봉 수',0,5000),
    settingSelect('lowerTimeframe','거래량 하위 시간봉',Object.keys(ifvgTimeframes).map(value=>[value,value])),
    settingBoolean('preventOverlap','영역 겹침 방지'),
    settingBoolean('showBull','상승 FVG 표시'),settingBoolean('showBear','하락 FVG 표시'),
    settingBoolean('showGapZone','원본 갭 영역 표시'),
    settingColor('gapColor','반전 전 영역 색상'),settingTransparency('gapTransparency','반전 전 영역'),
    settingColor('gapMidlineColor','반전 전 중앙선 색상'),
    settingSelect('gapMidlineStyle','반전 전 중앙선 종류',lineStyleChoices),
    settingTransparency('gapMidlineTransparency','반전 전 중앙선'),
    settingColor('originalZoneColor','반전 후 왼쪽 영역 색상'),
    settingTransparency('originalZoneTransparency','반전 후 왼쪽 영역'),
    settingColor('originalMidlineColor','반전 후 왼쪽 중앙선 색상'),
    settingSelect('originalMidlineStyle','반전 후 왼쪽 중앙선 종류',lineStyleChoices),
    settingTransparency('originalMidlineTransparency','반전 후 왼쪽 중앙선'),
    settingColor('bullColor','상승 색상'),settingTransparency('bullZoneTransparency','상승 iFVG 영역'),
    settingColor('bearColor','하락 색상'),settingTransparency('bearZoneTransparency','하락 iFVG 영역'),
    settingTransparency('inversionMidlineTransparency','iFVG 빨간 중앙선'),
    settingTransparency('buyVolumeTransparency','매수 거래량 막대'),
    settingTransparency('sellVolumeTransparency','매도 거래량 막대'),
    settingTransparency('dividerTransparency','검은 수직 구분선'),
    settingSelect('textSize','거래량 글자 크기',['Auto','Tiny','Small','Medium','Large'].map(value=>[value,value])),
    settingTransparency('textTransparency','거래량·FVG 글자'),
    settingTransparency('inversionTextTransparency','iFVG 글자'),
    settingTransparency('gapSignalTransparency','FVG 신호'),
    settingTransparency('inversionSignalTransparency','iFVG 신호')
  ]},
  macd:{title:'MACD 설정',settings:macdSettings,fields:[
    settingColor('bullColor','MACD 상승 색상'),settingColor('bearColor','MACD 하락 색상'),settingColor('signalColor','시그널 색상'),
    settingColor('positiveHistogram','양수 히스토그램 색상'),settingColor('negativeHistogram','음수 히스토그램 색상'),
    settingColor('bullFill','상승 영역 색상'),settingColor('bearFill','하락 영역 색상'),
    settingNumber('fastLength','단기 기간',1,200),settingNumber('slowLength','장기 기간',1,200),settingNumber('signalLength','시그널 기간',1,200),
    settingSelect('source','가격 기준',settingPriceChoices),settingSelect('maType','MACD 평균 방식',[['EMA','EMA'],['SMA','SMA']]),
    settingSelect('signalType','시그널 평균 방식',[['EMA','EMA'],['SMA','SMA']]),
    settingNumber('width','MACD 선 굵기 (px)',0.5,8,0.1),settingNumber('signalWidth','시그널 굵기 (px)',0.5,8,0.1),
    settingBoolean('showFill','두 선 사이 영역 채우기'),settingBoolean('showHistogram','히스토그램 표시')
  ]},
  rsi:{title:'RSI 설정',settings:rsiSettings,fields:[
    ...oscillatorColorFields,settingNumber('length','RSI 기간',2,200),settingSelect('source','가격 기준',settingPriceChoices),
    settingNumber('lower','하단 기준선',1,49),settingNumber('upper','상단 기준선',51,99),
    settingNumber('width','선 굵기 (px)',0.5,8,0.1),settingBoolean('showFill','영역 채우기')
  ]},
  cci:{title:'CCI 설정',settings:cciSettings,fields:[
    ...oscillatorColorFields,settingNumber('length','CCI 기간',2,200),settingSelect('source','가격 기준',settingPriceChoices),
    settingNumber('constant','계산 상수',0.001,1,0.001),settingNumber('lower','하단 기준선',-1000,-1),settingNumber('upper','상단 기준선',1,1000),
    settingNumber('width','선 굵기 (px)',0.5,8,0.1),settingBoolean('showFill','영역 채우기')
  ]},
  'extended-ob':{title:'Order Block 확장 설정',settings:extendedOrderBlockSettings,fields:[
    settingColor('bullColor','상승 영역 색상'),settingColor('bearColor','하락 영역 색상'),settingColor('textColor','텍스트·구분선 색상'),
    settingNumber('swingLength','스윙 길이',3,1000),settingNumber('maxATRMult','최대 크기 (ATR 배수)',0.1,100,0.1),
    settingSelect('zoneCount','표시 개수 (방향별)',[['One','1개'],['Low','3개'],['Medium','5개'],['High','10개']]),
    settingSelect('obEndMethod','무효화 기준',[['Wick','꼬리 (Wick)'],['Close','몸통 (Close)']]),
    settingBoolean('showInvalidated','과거 무효화 영역 표시'),settingBoolean('volumetricInfo','거래량 정보 표시'),settingBoolean('combine','겹치는 영역 병합')
  ]},
  ict:{title:'ICT Concept 설정',settings:ictSettings,fields:[
    ...[['structureBull','상승 구조 색상'],['structureBear','하락 구조 색상'],['fvgBull','상승 FVG 색상'],['fvgBear','하락 FVG 색상'],['liquidityBull','매수측 유동성 색상'],['liquidityBear','매도측 유동성 색상'],['obBull','상승 OB 색상'],['obBear','하락 OB 색상'],['viColor','거래량 불균형 색상'],['weeklyColor','주간 갭 색상']].map(([key,label])=>settingColor(key,label)),
    settingNumber('structureLength','시장 구조 길이',3,10),settingNumber('swingLength','OB 스윙 길이',3,100),
    settingNumber('liquidityMargin','유동성 허용 폭 (ATR 나눗수)',0.1,10,0.1),
    settingNumber('liquidityCount','유동성 영역 수 (방향별)',1,50),settingNumber('fvgCount','FVG 수 (방향별)',1,20),
    settingNumber('viCount','거래량 불균형 수',1,100),settingNumber('obCount','OB 수 (방향별)',1,10),settingNumber('weeklyCount','주간 갭 수',1,50),
    ...[['showStructure','MSS·BOS 표시'],['showLiquidity','유동성 표시'],['showFvg','FVG 표시'],['showOb','ICT OB 표시'],['showVi','거래량 불균형 표시'],['showWeekly','주간 갭 표시']].map(([key,label])=>settingBoolean(key,label))
  ]}
}
function initializeAdditionalSettingsPanels() {
  for(const [name,definition] of Object.entries(additionalSettingsPanels)) {
    const trigger=document.querySelector('[data-settings-panel="'+name+'"]')
    if(!trigger)continue
    const dialog=document.createElement('dialog');dialog.className='ma-dialog';dialog.id='settings-'+name
    const title=document.createElement('h2');title.id=dialog.id+'-title';title.textContent=definition.title;dialog.setAttribute('aria-labelledby',title.id)
    const form=document.createElement('form'),inputs={},colors=[]
    for(const field of definition.fields) {
      const row=document.createElement(field.type==='color'?'div':'label');row.className='fib-field'
      const caption=document.createElement('span');caption.textContent=field.label
      const input=document.createElement(field.type==='select'?'select':'input');inputs[field.key]=input
      if(field.type==='select')for(const [value,label] of field.choices){const option=document.createElement('option');option.value=value;option.textContent=label;input.append(option)}
      else input.type=field.type==='color'?'hidden':field.type==='boolean'?'checkbox':'number'
      if(field.type==='number'){input.min=field.min;input.max=field.max;input.step=field.step;input.required=true}
      row.append(caption,input);form.append(row)
      if(field.type==='color') {
        const button=document.createElement('button');button.type='button';button.setAttribute('aria-label',field.label+' 선택');row.append(button)
        const palette=document.createElement('div');palette.className='ma-palette';palette.id=dialog.id+'-'+field.key;palette.hidden=true;palette.setAttribute('aria-label',field.label+' 팔레트');form.append(palette)
        button.setAttribute('aria-controls',palette.id);button.setAttribute('aria-expanded','false')
        const update=()=>{button.textContent='색상 선택 '+input.value.toUpperCase();button.style.borderLeft='18px solid '+input.value;for(const swatch of palette.children)swatch.setAttribute('aria-pressed',String(swatch.dataset.color===input.value.toLowerCase()))}
        for(const color of fibonacciPaletteColors){const swatch=document.createElement('button');swatch.type='button';swatch.dataset.color=color;swatch.style.backgroundColor=color;positionPaletteSwatch(swatch,palette.children.length);swatch.title=color.toUpperCase();swatch.setAttribute('aria-label',color.toUpperCase());swatch.addEventListener('click',()=>{input.value=color;update();palette.hidden=true;button.setAttribute('aria-expanded','false');button.focus()});palette.append(swatch)}
        button.addEventListener('click',()=>{palette.hidden=!palette.hidden;button.setAttribute('aria-expanded',String(!palette.hidden))});colors.push({update,palette,button})
      }
    }
    const actions=document.createElement('div');actions.className='ma-actions';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';cancel.addEventListener('click',()=>dialog.close());const apply=document.createElement('button');apply.type='submit';apply.textContent='적용';actions.append(cancel,apply);form.append(actions);dialog.append(title,form);document.body.append(dialog)
    const open=()=>{for(const field of definition.fields){const input=inputs[field.key],value=definition.settings[field.key];if(field.type==='boolean')input.checked=value;else input.value=field.type==='color'?value.slice(0,7):value}for(const color of colors){color.update();color.palette.hidden=true;color.button.setAttribute('aria-expanded','false')}dialog.showModal()}
    trigger.style.cursor='pointer';trigger.style.borderBottom='1px dotted var(--muted)';trigger.setAttribute('aria-controls',dialog.id);trigger.addEventListener('click',event=>{event.preventDefault();open()});trigger.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open()}})
    form.addEventListener('submit',event=>{event.preventDefault();for(const field of definition.fields){const input=inputs[field.key];definition.settings[field.key]=field.type==='boolean'?input.checked:field.type==='number'?input.valueAsNumber:field.key==='textColor'?input.value+(definition.settings.textColor.slice(7)||'80'):input.value}saveIndicatorPreferences(name);dialog.close();load(true)})
  }
}
