export const METHODS = Object.freeze(['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']);
export const MAX_BODY = 1024*1024;
export const MAX_RESPONSE = 1024*1024;
const encoder = new TextEncoder();
const forbidden = /^(?:accept-charset|accept-encoding|access-control-request-headers|access-control-request-method|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;
const tokenPattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function fail(s){throw new Error(s);}
export function prepare({method,url,query=[],headers=[],auth='none',secret='',username='',bodyType='none',body='',timeout=15000}){
  if(!METHODS.includes(method))fail('対応していないHTTPメソッドです。');
  if(typeof url !== 'string'||url.length>4096)fail('URLは4096文字以内にしてください。');
  let target;
  try{target=new URL(url);}catch{fail('完全なURLを入力してください。例： https://api.example.com/items');}
  if(!['https:','http:'].includes(target.protocol)||!target.hostname||target.username||target.password||target.hash)fail('HTTP(S)のURLを使用し、ユーザー情報と # 以降は含めないでください。');
  if(query.length>40||headers.length>40)fail('クエリとヘッダーは各40件までです。');
  for(const [name,val] of query){
    if(!name && !val)continue;
    if(typeof name!=='string'||typeof val!=='string'||!name)fail('クエリ名を入力してください。');
    target.searchParams.append(name,val);
  }
  if(target.href.length>8192)fail('クエリを含むURLは8192文字以内にしてください。');

  const built=new Headers();
  for(const [name,value] of headers){
    if(!name&&!value)continue;
    if(typeof name!=='string'||typeof value!=='string'||!tokenPattern.test(name)||forbidden.test(name)||/[\x00-\x1F\x7F]/.test(value))fail('ヘッダー名または値が無効です。ブラウザーが制限するヘッダーも送信できません。');
    if(built.has(name))fail('同じヘッダー名は1つだけ指定してください。');
    if(name.length+value.length>8192)fail('ヘッダーは1件8192文字以内にしてください。');
    try{built.set(name,value);}catch{fail('ヘッダーの形式が無効です。');}
  }
  if(!['none','bearer','basic'].includes(auth))fail('未対応の認証方式です。');
  if(typeof secret!=='string'||typeof username!=='string'||secret.length+username.length>8192)fail('認証情報が長すぎます。');
  if(auth!=='none'){
    if(target.protocol!=='https:')fail('認証情報を送信するにはHTTPSが必要です。');
    if(!secret||/[\x00-\x1F\x7F]/.test(secret+username))fail('認証情報を入力してください。改行は使用できません。');
    if(built.has('authorization'))fail('認証欄と Authorization ヘッダーは併用できません。');
    if(auth==='bearer'){
      if(!/^[A-Za-z0-9._~+/=-]+$/.test(secret))fail('Bearerトークンが無効です。');
      built.set('Authorization','Bearer '+secret);
    } else {
      if(username.includes(':'))fail('Basic認証のユーザー名に : は使用できません。');
      const bytes=encoder.encode(username+':'+secret);
      built.set('Authorization','Basic '+btoa(String.fromCharCode(...bytes)));
    }
  }
  if(target.protocol!=='https:'&&built.has('authorization'))fail('Authorization ヘッダーはHTTPSでのみ使用できます。');
  if(!Number.isInteger(timeout)||timeout<1000||timeout>60000)fail('制限時間は1〜60秒です。');
  if(!['none','json','text'].includes(bodyType))fail('未対応の本文形式です。');
  const allowBody=!['GET','HEAD'].includes(method);
  if(allowBody && bodyType!=='none'){
    if(typeof body!=='string'||encoder.encode(body).byteLength>MAX_BODY)fail('送信本文は1 MiB以内です。');
    if(bodyType==='json'){
      try{JSON.parse(body);}catch{fail('JSON本文の形式が正しくありません。');}
      if(!built.has('content-type'))built.set('Content-Type','application/json');
    } else if(!built.has('content-type'))built.set('Content-Type','text/plain;charset=UTF-8');
  }

  return {target:target.href, timeout, options:{
    method, headers:built, body:allowBody&&bodyType!=='none'?body:undefined,
    mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'
  }};
}
// Never print request values: URL/path/query, credentials, headers, and body may all be secret.
export function curlExample(request){
  const {options}=request;let lines=['curl --request '+options.method+' \'https://example.invalid/API_PATH\''];
  for(const [name] of options.headers){
    // Even a custom header name may disclose an internal product. Only standard content-type is named.
    const label=name==='content-type'?'Content-Type':'HEADER_NAME';
    lines.push("  --header '"+label+": <VALUE>'");
  }
  if(options.body!==undefined)lines.push("  --data-raw '<REQUEST_BODY>'");
  return lines.join(' \\\n');
}
export async function readLimited(response,limit=MAX_RESPONSE){
  const reader=response.body?.getReader();if(!reader)return {text:'',bytes:0,truncated:false};
  const decoder=new TextDecoder();let text='',bytes=0,truncated=false;
  try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      const remain=limit-bytes, n=Math.min(remain,value.byteLength);
      text+=decoder.decode(value.subarray(0,n),{stream:true});bytes+=n;
      if(n<value.byteLength){truncated=true;await reader.cancel();break;}
    }
    text+=decoder.decode();
  }finally{reader.releaseLock();}
  return {text,bytes,truncated};
}
export function prettyJSON(raw){
  try{return JSON.stringify(JSON.parse(raw),null,2)}catch{return raw;}
}
export function mockResponse(method,bodyType){
  const data={ok:true,method,bodyType,message:'模擬応答です。外部通信はしていません。',items:[{id:1,name:'テスト項目'}]};
  return new Response(method==='HEAD'?null:JSON.stringify(data),{status:method==='POST'?201:200,headers:{'Content-Type':'application/json; charset=utf-8','X-Demo-Mode':'mock'}});
}
export function displayError(error,reason){
  if(reason==='timeout')return '制限時間を超えたため通信を中止しました。';
  if(reason==='cancel')return '通信を中止しました。';
  return '通信できませんでした。URL、ネットワーク、CORS、混在コンテンツ、リダイレクトを確認してください。';
}

// Mask explicit authentication secrets in displayed replies, even if an API echoes them.
export function redactCredentials(value, request, secret=''){
  const auth=request.options.headers.get('authorization')||'';
  const raw=auth.replace(/^(?:Bearer|Basic) /i,'');
  const values=[auth,raw,secret,secret&&encodeURIComponent(secret),secret&&JSON.stringify(secret).slice(1,-1)]
    .filter(v=>v); 
  let out=value;
  for(const v of [...new Set(values)].sort((a,b)=>b.length-a.length))out=out.split(v).join('[認証情報を非表示]');
  return out;
}
