import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,stepMatch,zones} from './match.mjs';
const idle=new Map();
test('dark respawns equip a different weapon and spawn no zombies',()=>{
  const s=createMatch('dark',['a','b']);
  const p=s.players[0];p.hp=0;p.respawn=.01;
  stepMatch(s,idle,.1,()=>0);
  assert.equal(p.hp,100);assert.equal(p.gun,1);
  s.spawn=-1;
  stepMatch(s,idle,.1,()=>0);
  assert.equal(s.zombies.length,0);
});
test('danger zones, crashes and lightning affect the arena',()=>{
  const s=createMatch('coop',['a','b']);
  Object.assign(s.players[0],{x:zones[0].x,y:zones[0].y});
  s.zoneSpawn[0]=0;
  stepMatch(s,idle,.1,()=>0);
  assert.ok(s.hazards.some(h=>h.type==='grave'));
  s.hazards.push({type:'crash',x:500,y:220,r:70,delay:0});
  stepMatch(s,idle,.1,()=>0);
  assert.equal(s.zombies.filter(z=>z.type==='burning').length,5);
  const p=s.players[0];
  s.hazards.push({type:'lightning',x:p.x,y:p.y,r:56,delay:0});
  stepMatch(s,idle,.1,()=>0);
  assert.ok(p.hp<100&&p.stun>0);
  assert.ok(p.achievements.includes('Struck by lightning'));
});
test('bomber death blasts nearby zombies and co-op keeps teammates safe from bullets',()=>{
  const s=createMatch('coop',['a','b']);s.spawn=10;
  s.zombies=[{type:'bomber',x:520,y:270,hp:10,cool:5},{type:'walker',x:550,y:270,hp:55,cool:5}];
  s.shots=[{x:520,y:270,vx:0,vy:0,life:1,damage:20,id:'a'},{x:s.players[1].x,y:270,vx:0,vy:0,life:1,damage:20,id:'a'}];
  stepMatch(s,idle,.016,()=>.5);
  assert.equal(s.zombies.length,0);assert.equal(s.players[1].hp,100);
});
test('PvPvZ can damage other players and cycles both scheduled bosses',()=>{
  const s=createMatch('pvpvz',['a','b']);const target=s.players[1];
  s.shots=[{x:target.x,y:target.y,vx:0,vy:0,life:1,damage:120,id:'a'}];
  stepMatch(s,idle,.016,()=>.5);
  assert.equal(target.hp,0);assert.ok(s.zombies.some(z=>z.type==='revenant'));
  s.time=48;stepMatch(s,idle,.016,()=>.5);
  assert.ok(s.zombies.some(z=>z.type==='witch'));
  s.time=120;stepMatch(s,idle,.016,()=>.5);
  assert.ok(s.zombies.some(z=>z.type==='helicopter'));
});
