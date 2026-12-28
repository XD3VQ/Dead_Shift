const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const db=new PGlite();
const ids=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003'];
async function query(id,sql,params=[]){
 return db.transaction(async tx=>{
  await tx.exec('set local role '+(id?'authenticated':'anon'));
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id||'']);
  return (await tx.query(sql,params)).rows;
 });
}
async function action(id,name,op,code=null){
 return (await query(id,'select public.manage_game_friend($1,$2,$3) value',[name,op,code]))[0].value;
}
async function list(id){return (await query(id,'select public.get_my_friends() value'))[0].value;}
(async()=>{
 try{
  await db.exec(`create role anon; create role authenticated; create schema auth;
   create table auth.users (id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to anon,authenticated;`);
  for(const file of ['supabase-setup.sql','supabase-account-setup.sql','supabase-friends.sql','supabase-friends.sql','supabase-player-directory.sql','supabase-player-directory.sql'])
   await db.exec(fs.readFileSync(path.join(root,file),'utf8'));
  for(let i=0;i<ids.length;i++){
   await db.query('insert into auth.users values ($1)',[ids[i]]);
   await query(ids[i],'select public.set_my_username($1)',[['Alpha','Beta_One','BetaXTwo'][i]]);
  }
  const [a,b,c]=ids;
  assert.deepEqual(await query(a,"select * from public.find_game_players('beta_')"),[{username:'Beta_One',relationship:'none'}]);
  await assert.rejects(query(null,'select public.get_my_friends()'));
  await assert.rejects(query(null,'select public.list_game_players()'));
  assert.deepEqual(await query(a,'select username from public.list_game_players()'),[{username:'Beta_One'},{username:'BetaXTwo'}]);
  assert.deepEqual(await query(a,"select username from public.list_game_players('beta_one')"),[{username:'BetaXTwo'}]);
  await assert.rejects(query(c,'select * from public.player_room_invites'));
  assert.equal(await action(a,'Beta_One','invite','ABCDEF'),'friends_only');
  assert.equal(await action(a,'Beta_One','request'),'ok');
  assert.equal(await action(b,'Alpha','request'),'already_requested');
  assert.equal(await action(a,'Beta_One','accept'),'request_unavailable');
  assert.equal((await list(b)).friends[0].relationship,'received');
  assert.equal(await action(b,'Alpha','accept'),'ok');
  assert.equal((await query(a,'select * from public.list_game_players()'))[0].relationship,'friend');
  assert.equal(await action(a,'Beta_One','invite','ABCDEF'),'ok');
  assert.equal(await action(a,'Beta_One','invite','BCDEFG'),'invite_cooldown');
  assert.deepEqual((await list(b)).invites,[{username:'Alpha',code:'ABCDEF'}]);
  assert.deepEqual((await list(c)).invites,[]);
  assert.equal(await action(b,'Alpha','dismiss','ABCDEF'),'ok');
  assert.deepEqual((await list(b)).invites,[]);
  await db.exec("update public.player_room_invites set sent_at=now()-interval '11 minutes', dismissed=false");
  assert.deepEqual((await list(b)).invites,[]);
  assert.equal(await action(a,'Beta_One','invite','BCDEFG'),'ok');
  assert.equal(await action(b,'Alpha','remove'),'ok');
  assert.deepEqual((await list(b)).invites,[]);
  await action(a,'Beta_One','request');
  await action(b,'Alpha','accept');
  await action(a,'Beta_One','invite','ABCDEF');
  await db.query('delete from auth.users where id=$1',[a]);
  assert.deepEqual(await list(b),{friends:[],invites:[]});
  console.log('Friend SQL passed: rerun, directory, privacy, requests, accept, invite, cooldown, expiry, removal and account deletion.');
 }finally{await db.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
