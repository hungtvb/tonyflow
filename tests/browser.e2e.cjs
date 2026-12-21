/* Real Chromium extension smoke test against a local, intercepted provider fixture.
 * No actual provider calls/credits. Run with Playwright bundled Chromium installed. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const ext=path.resolve(__dirname,'../extension'),userData=fs.mkdtempSync(path.join(os.tmpdir(),'tonyflow-e2e-'));
 let ctx;
 try{
  ctx=await chromium.launchPersistentContext(userData,{channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext],viewport:{width:1100,height:800}});
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:15000});
  const id=new URL(worker.url()).host;
  const png=fs.readFileSync(path.join(ext,'icons/128.png'));
  // Use a synthetic page on the exact provider origin, never network access to Flow.
  await ctx.route('https://flow.google.com/**',async route=>{
   if(route.request().url().includes('/mock-result.png'))return route.fulfill({status:200,contentType:'image/png',body:png});
   return route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><textarea id="prompt"></textarea><button id="generate">Generate</button><div id="busy" hidden>Generating</div><div id="results"></div><script>let sequence=0;document.querySelector('#generate').onclick=()=>{const prompt=document.querySelector('#prompt'),busy=document.querySelector('#busy');if(!prompt.value)return;window.sentPrompt=prompt.value;window.clickCount=(window.clickCount||0)+1;prompt.value='';busy.hidden=false;setTimeout(()=>{let image=document.createElement('img');image.src='/mock-result.png?job='+(++sequence);document.querySelector('#results').append(image);busy.hidden=true;},300);};</script>`});
  });
  const provider=await ctx.newPage();await provider.goto('https://flow.google.com/project/test');
  const studio=await ctx.newPage();const errors=[];studio.on('pageerror',e=>errors.push(e.message));
  await studio.goto('chrome-extension://'+id+'/studio.html');
  await studio.locator('#total').waitFor();await studio.getByRole('button',{name:'Kết nối AI',exact:true}).click();
  await studio.locator('#profileKind').selectOption('image');
  await studio.locator('#refreshTabs').click();
  await studio.waitForFunction(()=>Boolean(document.querySelector('#tabSelect')?.value),null,{timeout:15000});
  await studio.locator('#bindTab').click();await studio.waitForFunction(()=>document.querySelector('#boundInfo').textContent.includes('Tab #'),null,{timeout:15000});
  await studio.locator('#sel-prompt').fill('#prompt');await studio.locator('#sel-submit').fill('#generate');await studio.locator('#sel-result').fill('#results img');await studio.locator('#sel-busy').fill('#busy');await studio.locator('#profileSave').click();await studio.waitForFunction(()=>document.querySelector('#toast')?.textContent==='Profile saved',null,{timeout:15000});
  await studio.getByRole('button',{name:'Tạo shot',exact:true}).click();await studio.locator('#shotTitle').fill('Fixture shot');await studio.locator('#shotKind').selectOption('image');await studio.locator('#shotPrompt').fill('Original test scene');await studio.getByRole('button',{name:'Lưu shot'}).click();
  await studio.getByText('Fixture shot',{exact:true}).waitFor();await studio.locator('#start').click();
  await studio.getByRole('button',{name:'Xác nhận & Generate'}).waitFor({timeout:15000});await studio.getByRole('button',{name:'Xác nhận & Generate'}).click();
  await studio.waitForFunction(()=>document.querySelector('#done').textContent==='1',null,{timeout:30000});
  assert.equal(await provider.evaluate(()=>window.sentPrompt),'Original test scene');
  assert.equal(await provider.evaluate(()=>window.clickCount),1);
  await studio.getByRole('button',{name:'Workflow',exact:true}).click();await studio.locator('#wfDemo').click();assert.equal(await studio.locator('.graph-node').count(),3);
  assert.deepEqual(errors,[]);
  console.log('Chromium extension smoke test passed: UI, calibration, actual DOM submit, result monitoring, graph.');
 }finally{await ctx?.close();fs.rmSync(userData,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
