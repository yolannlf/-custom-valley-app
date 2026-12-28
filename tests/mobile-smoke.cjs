/* Browser regression on an isolated local fixture, never connected to production. */
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const root=path.resolve(__dirname,'..');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium'].find(p=>fs.existsSync(p));
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 const name=pathname==='/'?'index.html':pathname.slice(1);
 if(!['GET','HEAD'].includes(req.method)||!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)||!Object.hasOwn(mime,path.extname(name))){res.writeHead(404).end();return}
 const f=path.join(root,name);if(!fs.existsSync(f)){res.writeHead(404).end();return}
 res.writeHead(200,{'Content-Type':mime[path.extname(name)],'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'none'; frame-src 'none'; form-action 'none'; object-src 'none'; base-uri 'self'"});res.end(fs.readFileSync(f));
});
async function waitFor(fn,timeout=10000){const t=Date.now();while(Date.now()-t<timeout){const r=await fn();if(r)return r;await delay(100)}throw Error('Timed out waiting for isolated app');}
async function connect(url){const ws=new WebSocket(url);await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true})});let seq=0;const queue=new Map(),errors=[];ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){const p=queue.get(m.id);if(!p)return;queue.delete(m.id);if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown'){errors.push(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text||'unknown page exception')}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{queue.delete(id);reject(Error('CDP timeout: '+method))},15000);queue.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});ws.send(JSON.stringify({id,method,params}))});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
 return {ws,call,evaluate,errors};}
const fixture=`(()=>{if(!document.body.innerText.includes('Non liée'))throw Error('test profile linked');const d=new Date();d.setDate(d.getDate()+2);d.setHours(9,30,0,0);state.clients=[{id:'mobile-fixture-client',name:'Client fictif avec un nom très long de contrôle',phone:'0600000000',email:'mobile@example.invalid',vehicle:'BMW test mobile'}];state.appts=[{id:'mobile-fixture-appt',clientId:'mobile-fixture-client',vehicle:'BMW test mobile configuration carrosserie assez longue',service:'Prestation fictive avec libellé de contrôle suffisamment long',date:d.toISOString(),status:'Confirmé',price:150,duration:4,createdAt:new Date().toISOString()}];render();return true})()`;
const metrics=`(()=>{const root=document.documentElement;const w=root.clientWidth;const nav=[...document.querySelectorAll('#app .nav button')].map(e=>{const b=e.getBoundingClientRect();return {label:e.innerText.replace(/\\s+/g,' '),w:b.width,h:b.height,left:b.left,right:b.right}});const wide=[...document.querySelectorAll('#app .page.on *')].filter(e=>{const b=e.getBoundingClientRect(),s=getComputedStyle(e);return b.width&&b.height&&s.visibility!=='hidden'&&b.right>w+3&&b.left>=0&&s.position!=='fixed'}).slice(0,6).map(e=>({tag:e.tagName,cls:typeof e.className==='string'?e.className:'',text:e.innerText?.trim().slice(0,40)||'',right:Math.round(e.getBoundingClientRect().right)}));return {w,sw:root.scrollWidth,nav,wide,title:document.querySelector('#title')?.innerText}})()`;
(async()=>{assert.ok(chrome,'Chrome not available; set CHROME_BIN');assert.equal(typeof WebSocket,'function','Node WebSocket support required');const profile=fs.mkdtempSync(path.join(os.tmpdir(),'cv-mobile-fixture-'));let browser;try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
 browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--remote-allow-origins=*','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});let browserLog='';browser.stderr.on('data',d=>browserLog=(browserLog+d).slice(-6000));browser.on('error',e=>browserLog+=String(e));
 const active=path.join(profile,'DevToolsActivePort');let port;try{port=await waitFor(()=>fs.existsSync(active)&&fs.readFileSync(active,'utf8').split('\n')[0])}catch(e){throw Error(e.message+' '+browserLog)} const endpoint='http://127.0.0.1:'+port;
 const failures=[];
 for(const width of [320,390,430]){
  const info=await fetch(endpoint+'/json/new?about:blank',{method:'PUT'}).then(r=>r.json());const c=await connect(info.webSocketDebuggerUrl);
  try{await c.call('Runtime.enable');await c.call('Page.enable');await c.call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true,screenWidth:width,screenHeight:844});await c.call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});const navResult=await c.call('Page.navigate',{url:origin+'/?fixture='+width});if(navResult.errorText)throw Error('Navigation fixture: '+navResult.errorText);
   try{await waitFor(async()=>await c.evaluate("document.readyState==='complete' && !document.body.classList.contains('cv181-loading') && document.querySelector('#app .nav button[data-p=home]')?.getBoundingClientRect().height>0"),20000)}catch(e){console.error('BOOT DEBUG',await c.evaluate("({location:location.href,ready:document.readyState,classes:document.body?.className,text:document.body?.innerText.slice(0,1000),scripts:[...document.scripts].map(x=>x.src).filter(Boolean)})"),c.errors);throw e}assert.equal(await c.evaluate(fixture),true);
   for(const page of ['home','planning','newrdv','clients','gmail','more']){
    const clicked=await c.evaluate(`(()=>{const b=document.querySelector('#app .nav button[data-cv-nav="${page}"]');if(!b)return false;b.click();return true})()`);if(!clicked){failures.push(`${width}px navigation missing ${page}`);continue}await delay(100);
    const m=await c.evaluate(metrics);console.log(JSON.stringify({width,page,...m}));
    if(m.w!==width||m.sw>width+2)failures.push(`${width}px ${page}: viewport ${m.w}, scroll ${m.sw}; ${JSON.stringify(m.wide)}`);
    if(m.nav.some(b=>b.h<44||b.w<35||b.left<-1||b.right>width+1))failures.push(`${width}px ${page}: navigation target outside viewport or <44px height`);
   }
   if(c.errors.length)failures.push(`${width}px page errors: ${c.errors.join('\n')}`);
  }finally{c.ws.close();await fetch(endpoint+'/json/close/'+info.id).catch(()=>{})}
 }
 assert.deepEqual(failures,[],'Mobile regression: '+failures.join('\n'));console.log('PASS : isolated Chromium rendering 320, 390, 430 px; six existing pages, navigation tap height and horizontal scroll.');
 }finally{if(browser){browser.kill('SIGTERM');await delay(200)}server.close();fs.rmSync(profile,{recursive:true,force:true})}
})().catch(err=>{console.error(err);process.exitCode=1;server.close()});
