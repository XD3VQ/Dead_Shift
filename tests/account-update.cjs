const {PGlite}=require('@electric-sql/pglite');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cwd=path.resolve(__dirname,'..');
const sql=name=>fs.readFileSync(cwd+'/'+name,'utf8');
const db=new PGlite();
const u='10000000-0000-4000-8000-000000000001',v='10000000-0000-4000-8000-000000000002';
const guest='20000000-0000-4000-8000-000000000001',event='30000000-0000-4000-8000-000000000001';
const base={coins:0,xp:0,weaponXp:[0,0,0,0],perks:[[],[],[],[]],loadout:{gun:0,throwables:['frag','freeze','blackhole','sticky']},ownedCosmetics:['survivor'],equipped:{Skin:'survivor'},claimedChallenges:[],achievements:[],stats:{kills:0,wardenKills:0,waves:0,runs:0,survivalSeconds:0,raiderKills:0,rescues:0},bestScores:{},settings:{sound:true,aimAssist:true}};
async function as(id,query,params=[]){
 return db.transaction(async tx=>{
  await tx.exec('set local role '+(id?'authenticated':'anon'));
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id||'']);
  return (await tx.query(query,params)).rows;
 });
}
async function rpc(id,name,params=[]){
 return (await as(id,'select public.'+name+'('+params.map((_,i)=>'$'+(i+1)).join(',')+') value',params))[0].value;
}
(async()=>{
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to anon,authenticated;
 insert into auth.users values ('${u}');`);
 await db.exec(sql('supabase-setup.sql'));
 await as(null,"insert into leaderboard_scores(player_name,score,mode,difficulty,kills) values ('Runner',11,'Regular','Normal',2),(' a@b.org ',10,'Regular','Normal',1)");
 await db.exec(sql('supabase-account-setup.sql'));
 await db.exec(sql('supabase-account-setup.sql'));
 await db.exec(sql('supabase-leaderboards.sql'));
 await db.exec(sql('supabase-leaderboards.sql'));
 await db.query('insert into auth.users values ($1)',[v]);
 const legacy=await as(null,'select player_name,score,mode,difficulty,kills from leaderboard_scores order by score desc,created_at asc limit 10');
 assert.deepEqual(legacy.map(x=>x.player_name),['Runner','Guest']);
 await as(null,"insert into leaderboard_scores(player_name,score,mode,difficulty,kills) values ('Legacy',20,'Regular','Normal',2)");
 await assert.rejects(as(null,'select user_id from leaderboard_scores'),/permission denied/);
 await assert.rejects(rpc(null,'initialize_my_progress'),/permission denied/);
 assert.equal(await rpc(u,'set_my_username',['Runner']),'Runner');
 await assert.rejects(rpc(v,'set_my_username',['rUnNeR']),/duplicate key/);
 assert.equal(await rpc(v,'set_my_username',['RunnerTwo']),'RunnerTwo');
 assert.equal((await as(null,"select player_name from leaderboard_scores where score=11"))[0].player_name,'Guest');
 await assert.rejects(as(null,"insert into leaderboard_scores(player_name,score,mode,difficulty,kills) values ('runner',21,'Regular','Normal',2)"),/username_reserved/);
 assert.equal((await rpc(u,'migrate_guest_progress',[guest,{...base,coins:800,stats:{...base.stats,runs:1}}])).progress.coins,800);
 assert.deepEqual(await rpc(v,'migrate_guest_progress',[guest,base]),{error:'guest_progress_already_transferred'});
 assert.equal((await rpc(v,'initialize_my_progress')).progress.coins,0);
 assert.equal((await as(v,'select count(*) n from player_progress'))[0].n,1);
 const loaded=await rpc(u,'get_my_progress');
 const award=[1,event,loaded.revision,100,400,[300,0,0,0],loaded.progress];
 const earned=await rpc(u,'award_game_progress',award);
 assert.equal(earned.progress.coins,900);
 assert.equal((await rpc(u,'award_game_progress',award)).duplicate,true);
 assert.deepEqual(await rpc(u,'award_game_progress',[3,event,earned.revision,100,0,[0,0,0,0],earned.progress]),{error:'progress_sequence_invalid'});
 assert.deepEqual(await rpc(u,'award_game_progress',[2,event,earned.revision,20001,0,[0,0,0,0],earned.progress]),{error:'progress_reward_invalid'});
 const badPerk={...earned.progress,perks:[['automatic'],[],[],[]]};
 assert.deepEqual(await rpc(u,'save_my_progress',[badPerk,earned.revision]),{error:'progress_invalid'});
 const saved=await rpc(u,'save_my_progress',[{...earned.progress,coins:9999,perks:[['magazine'],[],[],[]]},earned.revision]);
 assert.equal(saved.progress.coins,900); assert.equal(saved.progress.perks[0][0],'magazine');
 assert.deepEqual(await rpc(u,'save_my_progress',[saved.progress,earned.revision]),{error:'40001'});
 assert.deepEqual(await rpc(v,'purchase_cosmetic',['arctic']),{error:'insufficient_coins'});
 const purchase=await rpc(u,'purchase_cosmetic',['arctic']);
 assert.equal(purchase.progress.coins,660);
 assert.equal((await rpc(u,'purchase_cosmetic',['arctic'])).already_owned,true);
 assert.deepEqual(await rpc(u,'submit_my_score',[150,'Regular','Normal',10]),{submitted:true});
 let leaderboard=await as(null,'select * from get_public_leaderboard()');
 assert.equal(leaderboard[0].player_name,'Runner');
 assert.deepEqual(Object.keys(leaderboard[0]),['player_name','score','mode','difficulty','kills','created_at','equipped_cosmetic']);
 assert.equal(await rpc(u,'delete_my_account'),true);
 assert.equal((await as(null,'select * from get_public_leaderboard()'))[0].player_name,'Deleted Player');
 await as(null,"insert into leaderboard_scores(player_name,score,mode,difficulty,kills) values ('EasyEndless',200,'Endless','Easy',9),('HardEndless',400,'Endless','Nightmare',17),('NormalMayhem',700,'Mayhem','Normal',31),('EasyHoldout',300,'Holdout','Easy',15),('SecondEndless',190,'Endless','Easy',8)");
 const easyEndless=await as(null,"select * from get_mode_leaderboard('Endless','Easy')");
 assert.deepEqual(easyEndless.map(entry=>[entry.player_name,entry.score]),[['Guest · EasyEndless',200],['Guest · SecondEndless',190]]);
 assert.deepEqual(Object.keys(easyEndless[0]),Object.keys(leaderboard[0]));
 assert.equal((await as(v,"select * from get_mode_leaderboard('Holdout','Easy')"))[0].score,300);
 assert.equal((await as(null,"select * from get_mode_leaderboard('Regular','Normal')"))[0].player_name,'Deleted Player');
 assert.equal((await as(null,"select * from get_mode_leaderboard('Endless','Hard')")).length,0);
 for(let i=0;i<11;i++){
  await as(null,"insert into leaderboard_scores(player_name,score,mode,difficulty,kills) values ($1,$2,'Mayhem','Nightmare',1)",['Ranking'+i,10+i]);
 }
 assert.deepEqual((await as(null,"select score from get_mode_leaderboard('Mayhem','Nightmare')")).map(r=>r.score),[20,19,18,17,16,15,14,13,12,11]);
 assert.equal((await db.query('select user_id from guest_progress_migrations where guest_id=$1',[guest])).rows[0].user_id,null);
 for(const table of ['player_profiles','player_progress','player_rpc_limits']) assert.equal((await db.query('select 1 from '+table+' where user_id=$1',[u])).rows.length,0);
 console.log('PostgreSQL', (await db.query('show server_version')).rows[0].server_version, 'migrations, rerun, auth trigger, RLS, migration, revisioning, rewards, cosmetics, leaderboard and deletion passed');
 const browser=await chromium.launch({executablePath:process.env.DEAD_SHIFT_CHROMIUM||'/usr/bin/chromium',headless:true});
 const url='http://127.0.0.1:3888/Dead_Shift/';
 const backend='https://**.supabase.co/**';
 const testId='10000000-0000-4000-8000-000000000003';
 let identity=null,signedOut=false,issued=0,loseRewardResponse=false,updatedPassword=false,modeRpcAvailable=true;
 const errors=[];
 async function context(options={}){
  const c=await browser.newContext(options);
  await c.route('**/*',r=>r.abort());
  await c.route(url+'*',r=>r.fulfill({contentType:'text/html',body:sql('index.html')}));
  await c.route(backend,async r=>{
   const req=r.request(), target=new URL(req.url()), path=target.pathname, data=req.postDataJSON()||{};
   const ok=value=>r.fulfill({json:value});
   try{
   if(path==='/auth/v1/signup'){
    identity={id:testId,email:data.email,user_metadata:data.data};
    await db.query('insert into auth.users values ($1)',[testId]);
    return ok(identity);
   }
   if(path==='/auth/v1/token'){
    issued++;return ok({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600,user:identity});}
   if(path==='/auth/v1/user'){
    if(req.method()==='PUT'){assert.equal(data.password,'updated-fixture-password');updatedPassword=true;}
    return ok(identity);
   }
   if(path==='/auth/v1/logout'){signedOut=true;return ok({});}
   if(path==='/auth/v1/recover')return ok({});
   if(path==='/rest/v1/player_profiles')return ok(await as(testId,'select username from player_profiles'));
   if(path==='/rest/v1/rpc/get_mode_leaderboard'){
    if(!modeRpcAvailable)return r.fulfill({status:404,json:{code:'PGRST202'}});
    return ok(await as(null,'select * from get_mode_leaderboard($1,$2)',[data.p_mode,data.p_difficulty]));
   }
   if(path==='/rest/v1/leaderboard_scores'&&req.method()==='GET'){
    const mode=target.searchParams.get('mode').slice(3),difficulty=target.searchParams.get('difficulty').slice(3);
    return ok(await as(null,'select player_name,score,kills from leaderboard_scores where mode=$1 and difficulty=$2 order by score desc,created_at asc limit 10',[mode,difficulty]));
   }
   if(path.startsWith('/rest/v1/rpc/')){
    const name=path.split('/').pop();
    assert.match(name,/^[a-z_]+$/);
    const result=await rpc(testId,name,Object.values(data));
    if(name==='award_game_progress'&&loseRewardResponse){loseRewardResponse=false;return r.abort();}
    return ok(result);
   }
   throw Error('unexpected route '+path);
   }catch(e){errors.push(e.message);return r.fulfill({status:400,json:{code:e.code,message:e.message}});}
  });
  return c;
 }
 async function page(c){const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(url);return p;}
 const environmentContext=await context({viewport:{width:1280,height:720}});
 const arena=await page(environmentContext);
 assert.deepEqual(await arena.evaluate(()=>[1,10,11,120,121,240,241,360,361,480].map(w=>{
  const e=environmentForWave(w,123);
  return [e.index,e.tier];
 })),[[0,0],[0,0],[1,0],[11,0],[0,1],[11,1],[0,2],[11,2],[0,3],[11,3]]);
 const shuffled=await arena.evaluate(()=>Array.from({length:24},(_,i)=>environmentForWave(481+i*10,123)));
 assert.equal(new Set(shuffled.slice(0,12).map(x=>x.index)).size,12);
 assert.notEqual(shuffled[0].index,11);
 assert.notEqual(shuffled[11].index,shuffled[12].index);
 assert.ok(shuffled.every(x=>x.tier===3));
 await arena.click('[data-mode="3"]');
 await arena.click('#start');
 await arena.waitForFunction(()=>audio?.state==='running'&&activeScore==='base');
 const maps=await arena.evaluate(()=>{
  const fingerprints=[],names=[];
  for(let i=0;i<12;i++){
   elapsed=i*300;updateEnvironment(waveNumber());
   names.push(mapThemes[mapThemeIndex].hazard);
   const pixels=b.getImageData(16,16,630,330).data;
   let hash=0;for(let j=0;j<pixels.length;j+=101)hash=(Math.imul(hash,31)+pixels[j])|0;
   fingerprints.push(hash);
  }
  return {fingerprints,names,zones:environmentZones.length};
 });
 assert.equal(new Set(maps.fingerprints).size,12);
 assert.equal(new Set(maps.names).size,12);
 const roster=await arena.evaluate(()=>{
  const result=[];
  for(let tier=0;tier<4;tier++)for(let map=0;map<12;map++){
   foes=[];
   const z=encounterBoss(map,{x:750,y:365},tier);
   result.push([bossSpec(z).id,z.bossTier,bossSpec(z).reward]);
   drawBossArmor(z);
   drawBossSilhouette(z);
  }
  foes=[];return result;
 });
 assert.equal(new Set(roster.map(([boss,tier])=>boss+tier)).size,48);
 assert.equal(new Set(roster.map(([, ,reward])=>reward)).size,12);
 assert.equal(roster.find(([id])=>id==='warden')[2],'Chain Gun');
 const balance=await arena.evaluate(()=>{
  const old={difficulty,elapsed,level,seed,foes};
  try{
   elapsed=0;level=0;difficulty=1;foes=[];
   const normal=enemy(0,{x:750,y:365}).hp;
   difficulty=2;
   const hard=enemy(0,{x:750,y:365}).hp;
   let ammo=0;seed=997;
   for(let i=0;i<10000;i++)if(ammoAvailable())ammo++;
   const earlyBoss=bossProgressHealthScale(0,4,true),lateBoss=bossProgressHealthScale(0,24,true);
   const timedBoss=bossProgressHealthScale(3,1,false);
   return {normal,hard,ammo,earlyBoss,lateBoss,timedBoss,chain:wardenChainGunChance};
  }finally{({difficulty,elapsed,level,seed,foes}=old)}
 });
 assert.equal(balance.hard,balance.normal*4);
 assert.ok(balance.ammo>900&&balance.ammo<1100);
 assert.ok(balance.lateBoss>balance.earlyBoss&&balance.timedBoss>1);
 assert.equal(balance.chain,.01);
 const attacks=await arena.evaluate(()=>{
  const z=encounterBoss(0,{x:750,y:365},3);
  z.hp=z.max*.15;z.cool=0;
  updateBossMove(z,.016,110);
  const result={phase:z.phaseStage,armed:bossZones.length};
  bossZones=[];foes=[];return result;
 });
 assert.equal(attacks.phase,2);
 assert.ok(attacks.armed>=3);
 assert.equal(maps.zones,2);
 await arena.evaluate(()=>{
  elapsed=120*30;updateEnvironment(waveNumber());foes=[];
  const zone=environmentZones[0];
  elapsed+=8;zone.offset=0;p.x=zone.x;p.y=zone.y;p.armor=0;p.hp=100;p.inv=0;p.dash=0;
  moveThroughEnvironment(0,0,.016);
 });
 assert.equal(await arena.evaluate(()=>environmentTier),1);
 assert.ok(await arena.evaluate(()=>p.hp<100));
 await arena.evaluate(()=>{
  elapsed=130*30;updateEnvironment(waveNumber());environmentBannerUntil=0;
  const originalLayout=mapLayout;
  for(let i=0;i<3;i++){
   const warden=enemy(4,{x:970,y:510});warden.hp=0;kill(warden);
   if(i<2&&mapWarning!==0)throw Error('Obstacle warning started early');
  }
  if(mapWarning!==2.5||mapLayout!==originalLayout)throw Error('Expected a warning before moving obstacles');
  updatePowerups(2.6);
 });
 assert.equal(await arena.evaluate(()=>mapThemes[mapThemeIndex].name),'Blacksite');
 assert.ok(await arena.evaluate(()=>mapLayout!==layout&&mapLayout.length>0&&mapWarning===0));
 await arena.keyboard.press('Escape');
 await arena.waitForFunction(()=>activeScore==='off');
 await arena.click('#audioSettings');
 await arena.locator('#audio-master').fill('38');
 await arena.uncheck('#audio-bossMusic');
 await arena.uncheck('#audio-dynamicMusic');
 await arena.check('#audio-reducedEffects');
 assert.equal(await arena.locator('#volume-master').textContent(),'38%');
 await arena.click('#go');
 assert.equal(await arena.evaluate(()=>mode),'pause');
 await arena.click('#save');
 await arena.reload();
 await arena.click('#continue');
 assert.deepEqual(await arena.evaluate(()=>[mapThemeIndex,environmentTier,profile.settings.audio.master,profile.settings.audio.reducedEffects]),[1,1,38,true]);
 assert.equal(await arena.evaluate(()=>gameScore()),'base');
 await arena.evaluate(()=>{profile.settings.audio.bossMusic=true;boss={hp:100};});
 assert.equal(await arena.evaluate(()=>gameScore()),'boss');
 await arena.evaluate(()=>{boss=null;for(let i=0;i<40;i++)fx(300,90,.4,.08,'noise');});
 assert.ok(await arena.evaluate(()=>voices.effects<=6&&voices.environment<=2&&voices.music<=8));
 await environmentContext.close();
 console.log('Endless wave boundaries, all 48 boss variants, phase attacks, environment hazards, saved arena, and audio passed');
 const rushContext=await context({viewport:{width:1280,height:720}});
 const rush=await page(rushContext);
 await rush.click('#bossRushButton');await rush.click('#start');
 await rush.waitForFunction(()=>bossRushRound===1&&livingBosses().length===1);
 await rush.evaluate(()=>{boss.hp=0;kill(boss);elapsed=6;bossRushDirector()});
 assert.equal(await rush.evaluate(()=>bossSpec(boss).id),'warden');
 await rush.evaluate(()=>finish('Boss Rush cleared'));
 assert.equal(await rush.locator('#submitScore').isVisible(),false);
 await rushContext.close();
 const guestContext=await context({viewport:{width:1366,height:768}});
 const g=await page(guestContext);
 assert.equal(await g.locator('#leaderboardPanel').isVisible(),false);
 assert.equal(await g.locator('#start').isVisible(),false);
 await g.click('[data-mode="0"]');
 assert.equal(await g.evaluate(()=>mode),'setup');
 assert.equal(await g.locator('#modeChoices').isVisible(),false);
 await g.evaluate(()=>{profile.xp=6000;saveProfile()});
 assert.equal(await g.evaluate(()=>playerLevel()),1);
 assert.equal(await g.locator('[data-diff="0"]').getAttribute('aria-pressed'),'true');
 assert.equal(await g.locator('[data-rank-diff="0"]').getAttribute('aria-pressed'),'true');
 await g.locator('#rankingResults').getByText(/No scores yet for Regular on Easy/).waitFor();
 const menuLayout=await g.evaluate(()=>{
  const start=document.querySelector('#start').getBoundingClientRect();
  const difficulty=document.querySelector('[aria-label="Difficulty"]').getBoundingClientRect();
  const leaderboard=document.querySelector('#leaderboardPanel').getBoundingClientRect();
  return {clear:start.left>leaderboard.right&&difficulty.left>leaderboard.right,
    startBelowDifficulty:start.top>difficulty.bottom};
 });
 assert.deepEqual(menuLayout,{clear:true,startBelowDifficulty:true});
 await g.click('#mapPicker');
 assert.equal(await g.locator('[data-map="-1"]').isEnabled(),true);
 assert.equal(await g.locator('[data-map="0"]').isDisabled(),true);
 assert.equal(await g.locator('.map-choice:disabled').count(),12);
 await g.keyboard.press('Escape');
 await g.click('#setupBack');
 await g.click('[data-mode="3"]');
 assert.equal(await g.locator('#mapPicker').isVisible(),false);
 await g.click('[data-diff="0"]');
 await g.locator('#rankingResults').getByText(/Guest · EasyEndless/).waitFor();
 await g.keyboard.press('KeyL');
 assert.equal(await g.evaluate(()=>document.activeElement.id),'leaderboardPanel');
 assert.equal(await g.locator('#rankingResults').getByText(/HardEndless/).count(),0);
 await g.click('[data-rank-diff="2"]');
 assert.equal(await g.locator('[data-diff="2"]').getAttribute('aria-pressed'),'true');
 await g.locator('#rankingResults').getByText(/Guest · HardEndless/).waitFor();
 await g.click('#setupBack');
 await g.click('[data-mode="2"]');
 await g.click('[data-diff="2"]');
 await g.locator('#rankingResults').getByText(/Guest · Ranking10/).waitFor();
 assert.equal(await g.locator('#rankingResults .rank-row').count(),10);
 modeRpcAvailable=false;
 await g.click('[data-rank-diff="1"]');
 await g.locator('#rankingResults').getByText(/NormalMayhem/).waitFor();
 assert.equal(await g.locator('#rankingResults').getByText(/Guest ·/).count(),0);
 modeRpcAvailable=true;
 await g.click('#setupBack');
 await g.click('[data-mode="1"]');
 await g.click('[data-rank-diff="1"]');
 await g.locator('#rankingResults').getByText(/No scores yet for Holdout on Normal/).waitFor();
 await g.click('[data-rank-diff="0"]');
 await g.locator('#rankingResults').getByText(/EasyHoldout/).waitFor();
 assert.equal(await g.evaluate(()=>variant),1);
 await g.click('#setupBack');
 await g.click('[data-mode="0"]');
 await g.click('#start');
 await g.evaluate(()=>finish('Overrun'));
 await g.getByRole('heading',{name:'Want to save your progress?'}).waitFor();
 assert.equal(await g.locator('#info').evaluate(el=>el.firstElementChild.id),'saveProgressPrompt');
 assert.equal(await g.evaluate(()=>profile.stats.runs),1);
 await g.keyboard.press('Enter');
 await g.locator('#authEmail').waitFor();
 await g.getByRole('button',{name:/back to results/i}).click();
 assert.equal(await g.locator('#saveProgressPrompt').count(),0);
 assert.equal(await g.evaluate(()=>profile.stats.runs),1);
 assert.equal(await g.locator('#submitScore').isVisible(),true);
 await g.reload();
 await g.click('[data-mode="0"]');
 await g.click('#start');
 await g.evaluate(()=>finish('Overrun'));
 assert.equal(await g.locator('#saveProgressPrompt').count(),0);
 assert.equal(await g.evaluate(()=>profile.stats.runs),2);
 await guestContext.close();
 const mobileGuest=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 const mg=await page(mobileGuest);
 assert.equal(await mg.locator('#leaderboardPanel').isVisible(),false);
 await mg.tap('#account');
 assert.equal(await mg.locator('#stage').evaluate(el=>getComputedStyle(el).transform),'none');
 assert.equal(await mg.locator('#authEmail').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)),16);
 assert.ok(await mg.locator('#authPassword').evaluate(el=>el.getBoundingClientRect().height>=44));
 await mg.locator('#authPassword').focus();
 const keyboard=await mg.evaluate(()=>{
  const descriptor=Object.getOwnPropertyDescriptor(window,'visualViewport');
  Object.defineProperty(window,'visualViewport',{configurable:true,value:{height:288,offsetTop:24,scale:1}});
  updateDialogViewport();
  const stage=$('stage').getBoundingClientRect(), footer=$('back').getBoundingClientRect();
  const field=$('authPassword').getBoundingClientRect(), info=$('info').getBoundingClientRect();
  const shortened={height:stage.height,footerVisible:footer.bottom<=stage.bottom,
    passwordVisible:field.bottom<=info.bottom&&field.top>=info.top};
  if(descriptor)Object.defineProperty(window,'visualViewport',descriptor);else delete window.visualViewport;
  document.activeElement.blur();updateDialogViewport();
  return shortened;
 });
 assert.deepEqual(keyboard,{height:288,footerVisible:true,passwordVisible:true});
 await mg.tap('#back');
 if(await mg.locator('#full').isVisible()){
  await mg.tap('#full');
  await mg.waitForFunction(()=>document.fullscreenElement!==null);
 }
 await mg.tap('#armory');
 await mg.tap('[data-armory-tab=cosmetics]');
 const shopScroller=await mg.locator('#info').boundingBox();
 const driver=await mobileGuest.newCDPSession(mg);
 const x=Math.round(shopScroller.x+shopScroller.width*.48);
 const y=Math.round(shopScroller.y+shopScroller.height*.78);
 await driver.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 for(let i=1;i<=5;i++)await driver.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*32}]});
 await driver.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await mg.waitForFunction(()=>$('info').scrollTop>10);
 await driver.detach();
 const shop=await mg.evaluate(()=>{
  const info=$('info');info.scrollTop=info.scrollHeight;
  const screen=$('stage').getBoundingClientRect(),back=$('back').getBoundingClientRect();
  const select=document.querySelector('[data-cosmetic-category]');
  return {scrolled:info.scrollTop>0,mainMenuVisible:back.bottom<=screen.bottom&&back.top>=screen.top,
    fieldSize:parseFloat(getComputedStyle(select).fontSize)};
 });
 assert.deepEqual(shop,{scrolled:true,mainMenuVisible:true,fieldSize:16});
 await mg.tap('#back');
 if(await mg.evaluate(()=>document.fullscreenElement!==null))await mg.evaluate(()=>document.exitFullscreen());
 await mg.tap('[data-mode="0"]');
 await mg.tap('#mapPicker');
 assert.equal(await mg.locator('[data-map="0"]').isDisabled(),true);
 await mg.tap('[data-map="-1"]');
 await mg.tap('#setupBack');
 await mg.tap('[data-mode="3"]');
 await mg.tap('[data-rank-diff="2"]');
 await mg.getByText('Guest · HardEndless',{exact:false}).waitFor();
 assert.equal(await mg.locator('[data-diff="2"]').getAttribute('aria-pressed'),'true');
 assert.equal(await mg.locator('#start').isVisible(),true);
 await mg.tap('#setupBack');
 await mg.tap('[data-mode="0"]');
 await mg.tap('#start');
 await mg.evaluate(()=>finish('Overrun'));
 await mg.tap('#saveProgressGuest');
 assert.equal(await mg.locator('#saveProgressPrompt').count(),0);
 assert.equal(await mg.evaluate(()=>mode),'end');
 assert.equal(await mg.locator('#submitScore').isVisible(),true);
 await mobileGuest.close();
 console.log('First-match guest prompt, account return, persistence, and portrait touch dismissal passed');
 const desktop=await context({viewport:{width:1366,height:768}});
 const p=await page(desktop);
 await p.evaluate(prog=>{localStorage.setItem('deadshift-progression-1',JSON.stringify(prog))},{...base,coins:500,stats:{...base.stats,runs:1}});
 await p.reload();
 await p.click('#account');
 await p.fill('#authUsername','BrowserRunner');await p.fill('#authEmail','runner@example.test');await p.fill('#authPassword','fixture-password');
 await p.click('[data-auth-action=signup]');
 await p.getByText(/Check your email/).waitFor();
 await p.fill('#authEmail','runner@example.test');await p.fill('#authPassword','fixture-password');
 await p.click('[data-account-action=recover]');await p.getByText(/a reset link has been sent/).waitFor();
 await p.fill('#authEmail','runner@example.test');await p.fill('#authPassword','fixture-password');
 await p.click('[data-auth-action=login]');
 await p.locator('#accountUsername').waitFor();
 await p.waitForFunction(()=>cloudReady);
 assert.equal(await p.evaluate(()=>profile.coins),500);
 const startLevel=await rpc(testId,'get_my_progress');
 const levelUp=await rpc(testId,'award_game_progress',[1,'30000000-0000-4000-8000-000000000002',startLevel.revision,0,800,[0,0,0,0],startLevel.progress]);
 assert.equal(levelUp.progress.xp,800);
 await p.reload();await p.waitForFunction(()=>cloudReady);
 await p.click('[data-mode="1"]');
 await p.click('#mapPicker');
 assert.equal(await p.locator('[data-map="0"]').isEnabled(),true);
 assert.equal(await p.locator('[data-map="1"]').isEnabled(),true);
 assert.equal(await p.locator('[data-map="2"]').isDisabled(),true);
 await p.click('[data-map="1"]');
 assert.match(await p.locator('#mapPicker').textContent(),/Blacksite/);
 await p.click('#start');
 assert.deepEqual(await p.evaluate(()=>[variant,timedMap,environmentTier,themedArena(),playerLevel()]),[1,1,0,true,3]);
 await p.keyboard.press('Escape');
 await p.click('#save');
 await p.reload();await p.waitForFunction(()=>cloudReady);
 await p.click('#continue');
 assert.deepEqual(await p.evaluate(()=>[variant,timedMap,environmentTier]),[1,1,0]);
 await p.keyboard.press('Escape');await p.click('#back');
 await p.click('[data-mode="0"]');
 assert.match(await p.locator('#mapPicker').textContent(),/Blackwater/);
 await p.click('#audioSettings');
 await p.locator('#audio-environment').fill('21');
 await p.uncheck('#audio-dynamicMusic');
 await p.waitForFunction(()=>!cloudBusy);
 const storedAudio=(await rpc(testId,'get_my_progress')).progress.settings.audio;
 assert.equal(storedAudio.environment,21);
 assert.equal(storedAudio.dynamicMusic,false);
 await p.click('#go');
 await p.click('#setupBack');
 await p.click('#armory');await p.click('[data-armory-tab=weapons]');
 await p.getByText(/Level 3 • 800 XP/).waitFor();
 await p.click('[data-armory-tab=cosmetics]');await p.click('[data-buy=arctic]');
 await p.waitForFunction(()=>profile.ownedCosmetics.includes('arctic'));
 await p.click('#back');await p.click('[data-mode="0"]');await p.click('#start');await p.keyboard.down('KeyD');
 await p.waitForTimeout(350);await p.keyboard.up('KeyD');
 assert.equal(await p.evaluate(()=>mode),'play');
 await p.keyboard.press('Escape');assert.equal(await p.evaluate(()=>mode),'pause');
 await p.click('#go');
 loseRewardResponse=true;
 await p.evaluate(()=>finish('Overrun'));
 await p.waitForFunction(()=>!cloudBusy);
 assert.equal(await p.locator('#saveProgressPrompt').count(),0);
 assert.ok(await p.evaluate(()=>readPendingCloud(authSession.user.id)?.rewardEvent));
 const acknowledged=await rpc(testId,'get_my_progress');
 await p.reload();
 await p.waitForFunction(()=>cloudReady&&!cloudBusy);
 assert.equal((await rpc(testId,'get_my_progress')).reward_sequence,acknowledged.reward_sequence);
 assert.equal(await p.evaluate(()=>profile.coins),acknowledged.progress.coins);
 await p.click('[data-mode="0"]');
 await p.click('#start');
 await p.evaluate(()=>finish('Overrun'));
 await p.waitForFunction(()=>!cloudBusy);
 await p.click('#submitScore');await p.getByText(/submitted/i).first().waitFor();
 const mobile=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 const m=await page(mobile);await m.tap('#account');
 await m.fill('#authEmail','runner@example.test');await m.fill('#authPassword','fixture-password');await m.tap('[data-auth-action=login]');
 await m.waitForFunction(()=>cloudReady);
 assert.equal(await m.evaluate(()=>profile.ownedCosmetics.includes('arctic')),true);
 assert.equal(await m.evaluate(()=>profile.settings.audio.environment),21);
 assert.equal(await m.evaluate(()=>profile.settings.audio.dynamicMusic),false);
 await m.tap('#back');await m.tap('#audioSettings');
 assert.equal(await m.locator('#audio-environment').inputValue(),'21');
 await m.tap('#go');await m.tap('[data-mode="3"]');await m.tap('#start');
 assert.deepEqual(await m.evaluate(()=>[mode,variant,mobile]),['play',3,true]);
 const screen=await m.locator('#world').boundingBox();
 const touch=(x,y)=>m.touchscreen.tap(screen.x+(1-y/360)*screen.width,screen.y+x/640*screen.height);
 let selected=await m.evaluate(()=>throwableSelection);
 await touch(498,153);
 assert.notEqual(await m.evaluate(()=>throwableSelection),selected);
 await touch(596,16);assert.equal(await m.evaluate(()=>mode),'pause');
 await m.tap('#go'); assert.equal(await m.evaluate(()=>mode),'play');
 await p.click('#back');await p.click('#account');await p.click('[data-account-action=logout]');await p.locator('#authEmail').waitFor();assert.equal(signedOut,true);
 await p.goto(url+'#access_token=fixture-access&refresh_token=fixture-refresh&type=recovery&expires_in=3600');
 await p.reload();
 await p.fill('#authNewPassword','updated-fixture-password');
 await p.click('[data-auth-action=password-update]');await p.getByText(/Password updated/).waitFor();
 assert.equal(updatedPassword,true);assert.equal(p.url(),url);
 await p.click('[data-account-action=logout]');
 assert.equal(await p.getByRole('button',{name:/continue with google/i}).count(),0);
 await m.evaluate(()=>setMode('menu'));await m.tap('#account');
 await m.tap('[data-account-action=delete-request]');await m.tap('[data-account-action=delete-confirm]');
 await m.locator('#authEmail').waitFor();
 assert.equal((await db.query('select 1 from auth.users where id=$1',[testId])).rows.length,0);
 assert.equal(issued,2);
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('Chromium desktop and portrait mobile, simulated Auth with real SQL RPCs, passed');
})().catch(e=>{console.error(e);process.exit(1)});
