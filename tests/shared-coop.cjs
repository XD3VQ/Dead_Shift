const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..');
const origin='http://127.0.0.1:3922', relay='ws://127.0.0.1:8922/rooms';
const html=fs.readFileSync(root+'/index.html','utf8').replace('wss://deadshift.duckdns.org/rooms',relay);
const http=require('node:http').createServer((req,res)=>{
 res.writeHead(200,{'Content-Type':'text/html'});res.end(html);
});
const child=spawn(process.execPath,['multiplayer/server/server.mjs'],{cwd:root,env:{...process.env,PORT:'8922',ALLOWED_ORIGINS:origin},stdio:'inherit'});
(async()=>{
 let browser;
 try{
  for(let i=0;i<30;i++){
   if(await fetch('http://127.0.0.1:8922/health').then(r=>r.ok).catch(()=>false))break;
   await new Promise(r=>setTimeout(r,100));
  }
  await new Promise(resolve=>http.listen(3922,"127.0.0.1",resolve));
  browser=await chromium.launch({executablePath:process.env.DEAD_SHIFT_CHROMIUM||'/usr/bin/chromium'});
  const host=await browser.newPage();
  const guest=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const errors=[];
  for(const page of [host,guest]){
   page.setDefaultTimeout(8000);
   page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
   await page.route('https://**',route=>route.abort());
   await page.goto(origin+'/');
   await page.getByRole('button',{name:'Multiplayer',exact:true}).click();
  }
  await host.evaluate(()=>localStorage.setItem('deadshift-survival-save-1','existing solo save'));
  await host.selectOption('#shared-mode','3');
  await host.click('#shared-create');
  await host.waitForFunction(()=>sharedRoom?.code);
  const code=await host.evaluate(()=>sharedRoom.code);
  await guest.fill('#shared-code',code);
  await guest.tap('#shared-join');
  await host.getByText('2/4 players').waitFor();
  await host.getByRole('button',{name:'Start match'}).click();
  await guest.waitForFunction(()=>mode==='play'&&foes.length>0);
  assert.equal(await guest.evaluate(()=>variant),3);
  assert.equal(await guest.evaluate(()=>environmentSeed),await host.evaluate(()=>environmentSeed));
  const x=await guest.evaluate(()=>p.x);
  await guest.keyboard.down('ArrowRight');
  await guest.waitForFunction(x=>p.x>x+5,x);
  await guest.keyboard.up('ArrowRight');
  await guest.keyboard.press('Digit2');
  await guest.waitForFunction(()=>p.gun===1);
  const xp=await host.evaluate(()=>profile.xp);
  await host.evaluate(()=>{const z=encounterBoss(2,{x:750,y:360},1);z.hp=z.max});
  await guest.waitForFunction(()=>foes.some(z=>z.bossId==='frost'&&z.bossTier===1));
  assert.equal(await host.evaluate(()=>profile.xp),xp);
  await host.evaluate(()=>finish('Overrun'));
  await guest.getByText('Overrun',{exact:true}).waitFor();
  assert.equal(await host.evaluate(()=>localStorage.getItem('deadshift-survival-save-1')),'existing solo save');
  assert.deepEqual(errors,[]);
  console.log('Main-engine Co-op passed: desktop host, mobile guest, shared Endless map and boss, guest movement and weapon selection, and match completion.');
 }finally{
  if(browser)await browser.close();
  http.close();child.kill();
 }
})().catch(e=>{console.error(e);process.exitCode=1});
