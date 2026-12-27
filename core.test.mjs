import test from 'node:test';
import assert from 'node:assert/strict';
import {METHODS,MAX_BODY,prepare,readLimited,prettyJSON,mockResponse,curlExample,displayError,redactCredentials} from './core.mjs';
const base={method:'GET',url:'https://example.invalid/api',query:[],headers:[],timeout:15000};
test('全7種類のHTTPメソッドを保持しGET/HEADは本文なし',()=>{
  for(const method of METHODS){
    const p=prepare({...base,method,bodyType:'json',body:'{"ok":true}'});
    assert.equal(p.options.method,method);
    assert.equal(p.options.body,['GET','HEAD'].includes(method)?undefined:'{"ok":true}');
    assert.equal(p.options.redirect,'error');
    assert.equal(p.options.credentials,'omit');
    assert.equal(p.options.referrerPolicy,'no-referrer');
  }
});
test('URLの危険なスキーム・資格情報・fragmentを拒否',()=>{
  for(const url of ['javascript:alert(1)','file:///a','https://foo:pass@example.invalid','https://example.invalid/#abc','//example.invalid','not a url','data:text/html,a']){
    assert.throws(()=>prepare({...base,url}));
  }
  assert.doesNotThrow(()=>prepare({...base,url:'http://example.invalid'}));
});
test('クエリの重複と日本語をURLエンコード',()=>{
  const p=prepare({...base,url:'https://example.invalid/api?x=1',query:[['x','2'],['q','日本 語'],['','']]});
  const u=new URL(p.target);assert.deepEqual(u.searchParams.getAll('x'),['1','2']);assert.equal(u.searchParams.get('q'),'日本 語');
});
test('ブラウザ制限の名前・改行・重複ヘッダーを拒否',()=>{
  for(const headers of [[['Cookie','a']],[['Origin','a']],[['Sec-Fetch-Site','a']],[['X-Test','abc\nxyz']],[['X-Test','a'],['x-test','b']],[['Foo Bar','x']]]){
    assert.throws(()=>prepare({...base,headers}));
  }
  assert.equal(prepare({...base,headers:[['X-Test','valid']]}).options.headers.get('x-test'),'valid');
});
test('JSON本文形式とサイズ、制限時間',()=>{
  assert.throws(()=>prepare({...base,method:'POST',bodyType:'json',body:'bad'}));
  assert.throws(()=>prepare({...base,method:'POST',bodyType:'text',body:'A'.repeat(MAX_BODY+1)}));
  assert.throws(()=>prepare({...base,timeout:999}));
  assert.throws(()=>prepare({...base,timeout:60001}));
  const p=prepare({...base,method:'POST',bodyType:'json',body:'{"enabled":false}'});
  assert.equal(p.options.headers.get('content-type'),'application/json');
});
test('認証のHTTPS制約、衝突、Bearer認証',()=>{
  const p=prepare({...base,auth:'bearer',secret:'fictional-test-token'});
  assert.equal(p.options.headers.get('authorization'),'Bearer fictional-test-token');
  assert.throws(()=>prepare({...base,url:'http://example.invalid',auth:'bearer',secret:'fake'}));
  assert.throws(()=>prepare({...base,url:'http://example.invalid',headers:[['Authorization','Bearer x']]}));
  assert.throws(()=>prepare({...base,auth:'bearer',secret:'fake',headers:[['Authorization','Bearer y']]}));
  assert.throws(()=>prepare({...base,auth:'bearer',secret:'bad\r\n'}));
});
test('Basic認証・秘密を含まないcurl例',()=>{
  const p=prepare({...base,method:'POST',url:'https://secret.invalid/path/secret-url',query:[['key','secret-query']],headers:[['X-key','secret-header']],auth:'basic',username:'alice',secret:'secret-pass',bodyType:'text',body:'secret-body'});
  assert.match(p.options.headers.get('authorization'),/^Basic /);
  const curl=curlExample(p);
  for(const f of ['secret-url','secret-query','secret-header','secret-pass','secret-body','secret.invalid','alice','x-key'])assert(!curl.includes(f));
  assert(curl.includes('POST'));assert(curl.includes('<REQUEST_BODY>'));assert(curl.includes('HEADER_NAME'));
});
test('応答中の明示認証情報をマスク',()=>{
  const p=prepare({...base,auth:'bearer',secret:'fakeAbcd'});
  assert(!redactCredentials('Bearer fakeAbcd fakeAbcd',p,'fakeAbcd').includes('fakeAbcd'));
});
test('レスポンス読取上限でストリームを中断',async()=>{
  const res=new Response(new Uint8Array(131).fill(65));
  const result=await readLimited(res,128);
  assert.equal(result.bytes,128);assert.equal(result.text.length,128);assert.equal(result.truncated,true);
});
test('本文上限ぴったりと空本文',async()=>{
  const r=await readLimited(new Response('abcd'),4);assert.deepEqual(r,{text:'abcd',bytes:4,truncated:false});
  assert.deepEqual(await readLimited(new Response(null)),{text:'',bytes:0,truncated:false});
});
test('JSON整形はコード実行せず文字列として保持',()=>{
  assert.equal(prettyJSON('{"x":"<img onerror=alert(1)>"}'),' {\n  "x": "<img onerror=alert(1)>"\n}'.trimStart());
  assert.equal(prettyJSON('<script>hello</script>'),'<script>hello</script>');
});
test('模擬応答は認証情報・リクエスト値を反射しない',async()=>{
  for(const method of METHODS){
    const res=mockResponse(method,'none');assert.equal(res.headers.get('x-demo-mode'),'mock');
    assert.equal(res.status,method==='POST'?201:200);
    if(method==='HEAD')assert.equal(await res.text(),'');
    else assert.equal((await res.json()).method,method);
  }
});
test('通信失敗は詳細例外を出さず日本語で説明',()=>{
  assert(!displayError(new Error('secret'),'').includes('secret'));
  assert.match(displayError(null,'timeout'),/制限時間/);
  assert.match(displayError(null,'cancel'),/中止/);
});
