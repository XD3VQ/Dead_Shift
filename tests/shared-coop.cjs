const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..');
const rules=process.env.DEAD_SHIFT_ROOM_MODE||'coop';
assert.ok(['coop','pvpvz','dark'].includes(rules));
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
   await page.route('**/rpc/get_coop_leaderboard',route=>{
    const {p_mode,p_difficulty}=route.request().postDataJSON();
    return route.fulfill({json:[{
      player_name:p_mode+' '+p_difficulty,score:1200,kills:8
    }]});
   });
   await page.goto(origin+'/');
   if(page===guest){
    await page.waitForFunction(()=>mode==='touch-settings');
    await page.tap('#go');
   }
   await page.getByRole('button',{name:'Multiplayer',exact:true}).click();
   assert.equal(await page.locator('#stage').isVisible(),false);
   assert.equal(await page.locator('#multiplayer-screen').isVisible(),true);
  }
  await host.evaluate(()=>localStorage.setItem('deadshift-survival-save-1','existing solo save'));
  await host.selectOption('#shared-rules',rules);
  if(rules==='coop'){
   await host.selectOption('#shared-mode','3');
   await host.selectOption('#shared-difficulty','2');
   await host.getByText('Endless Nightmare',{exact:false}).waitFor();
   await host.selectOption('#shared-difficulty','0');
   await host.getByText('Endless Easy',{exact:false}).waitFor();
   await host.evaluate(()=>{
    profile.ownedCosmetics.push('nightwatch');profile.equipped.Skin='nightwatch';
   });
   await guest.evaluate(()=>{
    profile.ownedCosmetics.push('foundry');profile.equipped.Skin='foundry';
   });
  }
  else await host.selectOption('#shared-map','2');
  await host.click('#shared-create');
  await host.waitForFunction(()=>sharedRoom?.code);
  const code=await host.evaluate(()=>sharedRoom.code);
  await guest.fill('#shared-code',code);
  await guest.tap('#shared-join');
  await host.getByText('2/4 players').waitFor();
  await host.getByRole('button',{name:'Start match'}).click();
  await guest.waitForFunction(()=>mode==='play');
  assert.equal(await guest.locator('#multiplayer-screen').isVisible(),false);
  assert.equal(await guest.evaluate(()=>sharedRoom.mode),rules);
  if(rules==='coop')assert.equal(await guest.evaluate(()=>variant),3);
  else assert.equal(await guest.evaluate(()=>mapThemeIndex),2);
  assert.equal(await host.evaluate(()=>foes.length>0),rules!=='dark');
  assert.equal(await guest.evaluate(()=>environmentSeed),await host.evaluate(()=>environmentSeed));
  const expectedWidth=rules==='coop'?3840:1280;
  assert.equal(await host.evaluate(()=>W),expectedWidth);
  assert.equal(await guest.evaluate(()=>W),expectedWidth);
  if(rules==='coop'){
   await host.evaluate(()=>{
    Object.assign(sharedPlayers()[0],{x:640,y:3});
    publishSharedArena();
   });
   await guest.waitForFunction(()=>p.y<8);
   await guest.keyboard.down('ArrowUp');
   await guest.waitForFunction(()=>p.y>H-45);
   await guest.keyboard.up('ArrowUp');
   assert.equal(await guest.evaluate(()=>Math.abs(p.y-cam.y-180)<1),true);
   assert.equal(await host.evaluate(()=>sharedPlayers()[0].y>H-50),true);
   await host.evaluate(()=>{
    Object.assign(sharedPlayers()[0],{x:670,y:365});
    publishSharedArena();
   });
   await guest.waitForFunction(()=>Math.abs(p.y-365)<15);
  }
  const position=await guest.evaluate(()=>[p.x,p.y]);
  await guest.keyboard.down('ArrowRight');
  await guest.keyboard.down('ArrowUp');
  await guest.waitForFunction(([x,y])=>Math.hypot(p.x-x,p.y-y)>5,position);
  await guest.keyboard.up('ArrowRight');
  await guest.keyboard.up('ArrowUp');
  if(rules==='coop'){
   await guest.keyboard.press('Digit2');
   await guest.waitForFunction(()=>p.gun===1);
   const xp=await host.evaluate(()=>profile.xp);
   await host.evaluate(()=>{const z=encounterBoss(2,{x:750,y:360},1);z.hp=z.max});
   await guest.waitForFunction(()=>foes.some(z=>z.bossId==='frost'&&z.bossTier===1));
   assert.equal(await host.evaluate(()=>profile.xp),xp);
   await host.waitForFunction(()=>sharedPlayers()[0]?.look?.Skin==='foundry');
   await guest.waitForFunction(()=>sharedPlayers()[0]?.look?.Skin==='nightwatch');
   const revive=await host.evaluate(()=>{
    const guest=sharedPlayers()[0];
    foes=[];
    Object.assign(p,{x:640,y:360,hp:0});
    Object.assign(guest,{x:648,y:360,hp:100});
    updateCoopRevives(9.9);
    const before=p.hp;
    guest.x=720;
    updateCoopRevives(.1);
    const reset=p.reviveHeld;
    guest.x=648;
    const wholeTeamRequired=!teamOverrun();
    updateCoopRevives(10);
    return {before,reset,wholeTeamRequired,after:p.hp};
   });
   assert.deepEqual(revive,{before:0,reset:0,wholeTeamRequired:true,after:50});
   await host.evaluate(()=>{
    const guest=sharedPlayers()[0];
    Object.assign(guest,{x:p.x+12,y:p.y,hp:0});
    updateCoopRevives(10);
    points=1234;kills=5;
   });
   await guest.waitForFunction(()=>p.hp===50);
   await guest.evaluate(()=>{
    const receive=playSharedEffects;
    window.combatEffectsSeen={};
    playSharedEffects=effects=>{
     receive(effects);
     if(effects.some(effect=>effect[0]==='fire')){
      window.combatEffectsSeen={
       flash:sharedFlashes.has(sharedRoom.host),
       trail:shots.some(shot=>shot.life>=.075),
       blood:effects.some(effect=>effect[0]==='blood'),
       sparks:sparks.some(spark=>spark.k==='#dc4034')
      };
     }
    };
   });
   await host.evaluate(()=>{
    foes=[];walls=[];
    Object.assign(p,{x:640,y:360,a:0,hp:50,gun:0,cool:0,dash:0,reload:0});
    p.ammo[0]=10;
    const target=enemy(0,{x:684,y:360});
    target.hp=1;
    fire();
    // The tracer and flash expire before the next full snapshot.
    shots=[];p.flash=0;
    sharedFrame(performance.now());
   });
   await guest.waitForFunction(()=>combatEffectsSeen.flash);
   assert.deepEqual(await guest.evaluate(()=>combatEffectsSeen),{
    flash:true,trail:true,blood:true,sparks:true
   });
   await host.evaluate(()=>{points=1234;kills=5});
  }else{
   const result=await host.evaluate(()=>{
    const guest=sharedPlayers()[0];
    Object.assign(p,{x:640,y:360,gun:0,a:0,cool:0,reload:0,ammo:[50,50,50,50]});
    Object.assign(guest,{x:670,y:360,hp:1,armor:0,dash:0,inv:0});
    foes=[];fire();
    const eliminated=guest.hp===0&&p.duelScore===1;
    const previous=guest.gun;
    respawnSharedPlayer(guest,3.1);
    return {eliminated,hp:guest.hp,changed:guest.gun!==previous};
   });
   assert.deepEqual(result,{eliminated:true,hp:100,changed:rules==='dark'});
  }
  await host.evaluate(()=>finish('Overrun'));
  await guest.getByText('Overrun',{exact:true}).waitFor();
  if(rules==='coop'){
   await guest.getByText('1,234',{exact:true}).waitFor();
   assert.equal(await guest.getByRole('button',{name:'Submit Co-op score'}).isDisabled(),true);
   await guest.tap('#resultsAccount');
   await guest.locator('#authEmail').waitFor();
   await guest.getByRole('button',{name:/back to results/i}).tap();
   await guest.getByText('1,234',{exact:true}).waitFor();
  }
  assert.equal(await host.evaluate(()=>localStorage.getItem('deadshift-survival-save-1')),'existing solo save');
  assert.deepEqual(errors,[]);
  console.log('Main-engine '+rules+' passed: desktop host, mobile guest, shared map, movement, mode rules, and match completion.');
 }finally{
  if(browser)await browser.close();
  http.close();child.kill();
 }
})().catch(e=>{console.error(e);process.exitCode=1});
