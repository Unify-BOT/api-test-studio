import{prepare,curlExample,readLimited,prettyJSON,mockResponse,displayError,redactCredentials}from'./core.mjs';
const $=id=>document.getElementById(id);
const text=(e,s)=>{e.textContent=s;};
let current=null, rawResponse='', curl='', lastTruncated=false, toastTimer;
const responseBody=$('result-body');
const btns=['copy-response','pretty'];
function toast(message){clearTimeout(toastTimer);text($('toast'),message);toastTimer=setTimeout(()=>text($('toast'),''),2300);}
function validation(message){text($('request-error'),message);}
function addRow(type,name='',value=''){
  const area=$(type==='query'?'query-list':'header-list');
  if(area.children.length>=40){toast('追加は40件までです。');return;}
  const row=document.createElement('div');row.className='kv-row';
  for(const [label,val,ph,cls] of [['名前',name,type==='query'?'例：limit':'例：Accept','key'],['値',value,type==='query'?'例：10':'例：application/json','value']]){
    const lab=document.createElement('label');text(lab,label);
    const inp=document.createElement('input');inp.value=val;inp.placeholder=ph;inp.className=cls;inp.maxLength=8192;inp.autocomplete='off';inp.spellcheck=false;
    if(type==='header'&&cls==='value')inp.type='password';
    lab.append(inp);row.append(lab);
  }
  const del=document.createElement('button');del.type='button';del.textContent='削除';del.addEventListener('click',()=>row.remove());row.append(del);area.append(row);
}
function getRows(id){return Array.from($(id).children,r=>[r.querySelector('.key').value,r.querySelector('.value').value]);}
function sync(){
  const real=$('mode').value==='real';
  text($('mode-note'),real?'指定先へ実際に送信します。通信先と内容を必ず確認してください。':'外部に通信せず、模擬応答だけを表示します。');
  text($('send'),real?'実際のAPIへ送信 →':'模擬応答を試す →');
  const auth=$('auth').value;$('username-label').hidden=auth!=='basic';$('secret-label').hidden=auth==='none';
  text($('secret-name'),auth==='bearer'?'Bearer トークン':'パスワード');
  const noBody=['GET','HEAD'].includes($('method').value);
  $('body-type').disabled=noBody;
  $('body-label').hidden=noBody||$('body-type').value==='none';
  $('format-body').hidden=noBody||$('body-type').value!=='json';
  text($('body-hint'),noBody?'このメソッドでは本文を送信しません。':'JSONまたはテキストを送信できます。');
}
function activate(tab){
  const group=tab.closest('[role=tablist]');
  for(const b of group.querySelectorAll('[role=tab]')){
    const selected=b===tab;b.setAttribute('aria-selected',selected);b.tabIndex=selected?0:-1;
    $(b.getAttribute('aria-controls')).hidden=!selected;
  }
}
for(const group of document.querySelectorAll('[role=tablist]')){
  const tabs=Array.from(group.querySelectorAll('[role=tab]'));
  for(const tab of tabs){
    tab.addEventListener('click',()=>activate(tab));
    tab.addEventListener('keydown',e=>{
      let i=tabs.indexOf(tab);
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();
      i=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      activate(tabs[i]);tabs[i].focus();
    });
  }
}
function cleanResult(){
  rawResponse='';curl='';lastTruncated=false;
  text($('result-status'),'―');$('result-status').className='';text($('result-time'),'―');text($('result-size'),'―');
  text($('result-mode'),'未送信');$('result-mode').className='pill';
  text($('result-body'),'まだ応答がありません。');text($('result-headers'),'まだ応答がありません。');text($('result-curl'),'リクエストを送信すると例が表示されます。');
  text($('response-notice'),'送信するとここに応答が表示されます。');$('search').value='';text($('matches'),'');
  for(const id of [...btns,'copy-curl'])$(id).disabled=true;
}
function clearFields(){
  if(current)return;
  $('mode').value='mock';$('method').value='GET';$('url').value='';$('auth').value='none';$('username').value='';$('secret').value='';$('body-type').value='none';$('body').value='';$('query-list').replaceChildren();$('header-list').replaceChildren();
  addRow('query');addRow('header');validation('');cleanResult();sync();activate($('tab-query'));activate($('tab-response'));
}
function loadSample(){
  clearFields();
  $('url').value='https://example.invalid/api/items';$('query-list').replaceChildren();addRow('query','limit','10');
  $('header-list').replaceChildren();addRow('header','Accept','application/json');sync();
}
function busy(on){
  // Do not allow destination or payload to change while a request is active.
  for(const el of document.querySelectorAll('.request input,.request select,.request textarea,.request button')){
    if(el.id==='cancel')el.disabled=!on;
    else if(el.id!=='body-type')el.disabled=on;
  }
  $('body-type').disabled=on||['GET','HEAD'].includes($('method').value);
  $('cancel').disabled=!on;
  if(!on)sync();
}
function requestData(){return {method:$('method').value,url:$('url').value,query:getRows('query-list'),headers:getRows('header-list'),auth:$('auth').value,username:$('username').value,secret:$('secret').value,bodyType:$('body-type').value,body:$('body').value,timeout:Number($('timeout').value)};}
function search(){
  const q=$('search').value.toLocaleLowerCase(), displayed=responseBody.textContent.toLocaleLowerCase();
  if(!q||!rawResponse){text($('matches'),'');return;}
  let from=0,count=0;while((from=displayed.indexOf(q,from))!==-1){count++;from+=q.length;}
  text($('matches'),count?'一致：'+count.toLocaleString('ja-JP')+'件':'一致する文字列はありません。');
}
async function copy(value,kind){
  if(!value)return;
  if(kind==='response'&&!window.confirm('応答本文には機密情報が含まれる可能性があります。クリップボードへコピーしますか？'))return;
  try{await navigator.clipboard.writeText(value);toast('コピーしました。');}catch{toast('コピーできません。表示欄から手動で選択してください。');}
}
async function send(){
  if(current)return;
  validation('');let request;
  try{request=prepare(requestData());}catch(err){validation(err.message);return;}
  const real=$('mode').value==='real';
  if(real){
    let target=new URL(request.target);
    if(!window.confirm('【実際の通信】\n'+request.options.method+' '+target.origin+' にURL・ヘッダー・認証・本文を送信します。ご自身または許可されたAPIであることを確認してください。'))return;
  }
  cleanResult();activate($('tab-response'));curl=curlExample(request);text($('result-curl'),curl);$('copy-curl').disabled=false;
  const controller=new AbortController();const job={controller,reason:''};current=job;busy(true);
  text($('result-mode'),real?'実際の通信':'模擬応答');$('result-mode').className=real?'pill real':'pill';text($('response-notice'),'応答を待っています…');
  const start=performance.now();const timer=setTimeout(()=>{job.reason='timeout';controller.abort();},request.timeout);
  try{
    let response;
    if(real){response=await fetch(request.target,{...request.options,signal:controller.signal});}
    else{
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(resolve,160);
        controller.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('中止','AbortError'));},{once:true});
      });
      response=mockResponse(request.options.method,$('body-type').value);
    }
    const result=await readLimited(response);
    rawResponse=redactCredentials(result.text,request,$('secret').value);lastTruncated=result.truncated;
    text($('result-status'),String(response.status));$('result-status').className=response.ok?'ok':'bad';
    text($('result-time'),Math.round(performance.now()-start)+' ms');
    text($('result-size'),result.bytes>=1024?(result.bytes/1024).toFixed(1)+' KiB':result.bytes+' B');
    // Output as plain text, never interpreted as HTML.
    text($('result-headers'),Array.from(response.headers,([key,value])=>key+': '+redactCredentials(value,request,$('secret').value)).join('\n')||'表示できるヘッダーはありません。');
    text(responseBody,rawResponse||'本文はありません。');
    text($('response-notice'),(real?'送信完了。':'模擬応答・外部通信なし。')+(lastTruncated?' 本文は1 MiBで打ち切りました。':''));
    for(const id of btns)$(id).disabled=!rawResponse;
    search();
  }catch(error){
    text($('response-notice'),displayError(error,job.reason));text($('result-status'),'中止・失敗');$('result-status').className='bad';text($('result-time'),Math.round(performance.now()-start)+' ms');
  }finally{clearTimeout(timer);current=null;busy(false);}
}
for(const id of ['mode','method','auth','body-type'])$(id).addEventListener('change',()=>{validation('');sync();});
$('add-query').addEventListener('click',()=>addRow('query'));
$('add-header').addEventListener('click',()=>addRow('header'));
$('sample').addEventListener('click',()=>{if(window.confirm('現在の入力内容をサンプルに置き換えますか？'))loadSample();});
$('clear').addEventListener('click',()=>{if(window.confirm('入力内容と応答を消去しますか？'))clearFields();});
$('send').addEventListener('click',send);
$('cancel').addEventListener('click',()=>{if(current){current.reason='cancel';current.controller.abort();}});
$('format-body').addEventListener('click',()=>{try{if($('body').value.length>1024*1024)throw new Error();$('body').value=JSON.stringify(JSON.parse($('body').value),null,2);validation('');}catch{validation('JSON本文の形式またはサイズを確認してください。');}});
$('pretty').addEventListener('click',()=>{if(lastTruncated){toast('本文が途中までのため整形できない場合があります。');}text(responseBody,prettyJSON(rawResponse));search();});
$('search').addEventListener('input',search);
$('copy-response').addEventListener('click',()=>copy(responseBody.textContent,'response'));
$('copy-curl').addEventListener('click',()=>copy(curl,'curl'));
document.querySelector('.guide-link').addEventListener('click',()=>$('guide').open=true);
loadSample();
