const W=960,H=540;
const weapons=[
  {name:'Pistol',delay:.26,speed:590,damage:28,pellets:1},
  {name:'SMG',delay:.10,speed:605,damage:13,pellets:1},
  {name:'Shotgun',delay:.59,speed:490,damage:18,pellets:5},
  {name:'Rifle',delay:.45,speed:720,damage:62,pellets:1}
];
const types={
  walker:{hp:45,speed:52,r:11,damage:8},bomber:{hp:60,speed:43,r:13,damage:8},
  hound:{hp:23,speed:131,r:8,damage:6},bruteDog:{hp:82,speed:89,r:13,damage:15},
  burning:{hp:48,speed:72,r:11,damage:11},crow:{hp:12,speed:142,r:6,damage:5},
  witch:{hp:440,speed:37,r:21,damage:17},revenant:{hp:380,speed:91,r:19,damage:22},
  helicopter:{hp:590,speed:59,r:25,damage:16}
};
export const zones=[{name:'Cemetery',x:172,y:165,r:97},{name:'Retirement Home',x:788,y:385,r:105}];
const keep=(v,min,max)=>Math.max(min,Math.min(max,v));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const pick=(values,rng)=>values[Math.floor(rng()*values.length)];
const angle=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
const weatherCycle=['clear','fog','snow','thunderstorm'];
export function createMatch(mode,ids){
  return {mode,time:0,wave:1,weather:'clear',players:ids.map((id,i)=>({id,name:'Player '+(i+1),x:400+i*48,y:270,hp:100,gun:i%4,score:0,downs:0,respawn:0,cool:0,burn:0,stun:0,achievements:[]})),
    zombies:[],shots:[],hazards:[],drops:[],effects:[],spawn:.5,zoneSpawn:[1,1],lightning:10,airdrop:26,bossWave:0,sequence:0,ended:false};
}
function spawn(state,type,x,y,source=''){
  if(state.zombies.length>=110)return;
  const stats=types[type];
  state.zombies.push({id:++state.sequence,type,x,y,source,hp:Math.round(stats.hp*(1+Math.min(2.6,(state.wave-1)*.085))),cool:0});
}
function achievement(player,name){
  if(!player.achievements.includes(name))player.achievements.push(name);
}
function hurt(state,p,damage,rng){
  if(p.hp<=0||p.safe>0)return;
  p.hp=Math.max(0,p.hp-damage);
  if(p.hp>0)return;
  p.downs++;p.respawn=state.mode==='coop'?6:3;
  if(state.mode!=='dark'&&!state.zombies.some(z=>z.type==='revenant'))spawn(state,'revenant',p.x,p.y,p.name);
}
function effect(state,x,y,r,color){
  if(state.effects.length<40)state.effects.push({x,y,r,color,life:.34});
}
function damageZombie(state,z,damage,p){
  if(z.hp<=0)return;
  z.hp-=damage;
  if(z.hp>0)return;
  if(p)p.score+=['witch','revenant','helicopter'].includes(z.type)?500:25;
  if(z.type==='bomber'){
    effect(state,z.x,z.y,64,'#ffae63');
    for(const other of state.zombies)if(other!==z&&distance(z,other)<64)damageZombie(state,other,70,p);
  }
}
function edge(rng){
  const pos=70+rng()*400;
  return pick([{x:20,y:pos},{x:940,y:pos},{x:pos+230,y:18},{x:pos+230,y:522}],rng);
}
function attack(state,z,target){
  const d=distance(z,target);
  if(z.cool>0)return;
  if(z.type==='witch'){
    for(let i=0;i<3;i++)spawn(state,'crow',z.x+Math.cos(i*2.09)*21,z.y+Math.sin(i*2.09)*21);
    z.cool=3.6;
  }else if((z.type==='bomber'||z.type==='helicopter')&&d<235){
    if(state.hazards.length<26)state.hazards.push({x:target.x,y:target.y,delay:z.type==='bomber'?1.15:.8,r:z.type==='bomber'?53:68,type:z.type==='bomber'?'grenade':'airstrike'});
    z.cool=z.type==='bomber'?3.2:2.2;
  }
}
export function stepMatch(state,inputs,dt,rng=Math.random){
  if(state.ended)return;
  state.time+=dt;
  state.wave=1+Math.floor(state.time/24);
  const nextWeather=state.mode==='dark'?'dark':weatherCycle[Math.floor(state.time/35)%weatherCycle.length];
  if(nextWeather!==state.weather){
    for(const p of state.players)if(p.hp>0&&['fog','snow','thunderstorm'].includes(state.weather))achievement(p,'Survived '+state.weather);
    state.weather=nextWeather;
  }
  const snow=state.weather==='snow',fog=state.weather==='fog';
  const alive=state.players.filter(p=>p.hp>0);
  if(!alive.length&&state.mode==='coop'){state.ended=true;return}
  for(const p of state.players){
    if(p.hp<=0){
      p.respawn-=dt;
      if(p.respawn<=0){
        p.hp=100;p.x=300+rng()*360;p.y=215+rng()*110;p.safe=1.2;p.burn=0;p.stun=0;
        if(state.mode==='dark')p.gun=(p.gun+1+Math.floor(rng()*(weapons.length-1)))%weapons.length;
      }
      continue;
    }
    p.safe=(p.safe||0)-dt;p.cool-=dt;p.stun-=dt;
    if(p.burn>0){p.burn-=dt;hurt(state,p,5*dt,rng);if(p.hp<=0)continue}
    const input=inputs.get(p.id);
    if(!input||p.stun>0)continue;
    const speed=snow?127:164,n=Math.max(1,Math.hypot(input.x,input.y));
    p.x=keep(p.x+input.x/n*speed*dt,14,W-14);
    p.y=keep(p.y+input.y/n*speed*dt,14,H-14);
    p.aim=input.aim;
    if(input.fire&&p.cool<=0&&state.shots.length<125){
      const gun=weapons[p.gun];p.cool=gun.delay;
      for(let i=0;i<gun.pellets;i++){
        const a=p.aim+(i-(gun.pellets-1)/2)*.11;
        state.shots.push({x:p.x+Math.cos(a)*14,y:p.y+Math.sin(a)*14,vx:Math.cos(a)*gun.speed,vy:Math.sin(a)*gun.speed,damage:gun.damage,id:p.id,life:fog?.36:.64});
      }
    }
  }
  state.spawn-=dt;
  if(state.mode!=='dark'&&state.spawn<=0){
    const e=edge(rng);
    spawn(state,pick(['walker','walker','bomber','hound',...(state.wave>=3?['bruteDog']:[])],rng),e.x,e.y);
    state.spawn=Math.max(.22,1.2-state.wave*.075)/Math.sqrt(Math.max(1,alive.length));
  }
  for(let i=0;state.mode!=='dark'&&i<zones.length;i++){
    const zone=zones[i];
    if(!alive.some(p=>distance(p,zone)<zone.r))continue;
    state.zoneSpawn[i]-=dt;
    if(state.zoneSpawn[i]<=0){
      if(state.hazards.length<26)state.hazards.push({x:zone.x+(rng()-.5)*130,y:zone.y+(rng()-.5)*105,r:17,delay:.72,type:i===0?'grave':'retirement'});
      state.zoneSpawn[i]=Math.max(.6,1.65-state.wave*.05);
    }
  }
  if(state.mode!=='dark'&&state.wave>=3&&state.wave%3===0&&state.bossWave!==state.wave){
    state.bossWave=state.wave;const e=edge(rng);
    spawn(state,state.wave%6===3?'witch':'helicopter',e.x,e.y);
  }
  if(state.time>=state.airdrop){
    state.airdrop+=29+rng()*10;
    const x=105+rng()*750,y=80+rng()*380;
    if(state.mode!=='dark'&&rng()<.42&&state.hazards.length<26)state.hazards.push({x,y,r:70,delay:2.4,type:'crash'});
    else if(state.drops.length<8)state.drops.push({x,y,life:24});
  }
  if(state.weather==='thunderstorm'&&state.time>=state.lightning){
    const target=pick([...alive,...state.zombies],rng);
    if(target&&state.hazards.length<26)state.hazards.push({x:target.x,y:target.y,r:56,delay:1.3,type:'lightning'});
    state.lightning=state.time+4.5;
  }
  for(const z of state.zombies){
    if(z.hp<=0)continue;
    const stats=types[z.type],target=alive.reduce((best,p)=>!best||distance(z,p)<distance(z,best)?p:best,null);
    if(!target)continue;
    z.cool-=dt;
    const wait=z.stun>state.time,d=distance(z,target),a=angle(z,target);
    if(!wait&&d>stats.r+8){const speed=stats.speed*(snow&&z.type!=='helicopter'?.68:1);z.x+=Math.cos(a)*speed*dt;z.y+=Math.sin(a)*speed*dt}
    if(!wait)attack(state,z,target);
    if(!wait&&d<stats.r+12&&z.cool<=0){
      hurt(state,target,stats.damage,rng);z.cool=.7;
      if(z.type==='burning')target.burn=3;
    }
  }
  state.shots=state.shots.filter(s=>{
    s.x+=s.vx*dt;s.y+=s.vy*dt;s.life-=dt;
    if(s.life<=0||s.x<0||s.x>W||s.y<0||s.y>H)return false;
    const owner=state.players.find(p=>p.id===s.id);
    const z=state.zombies.find(z=>z.hp>0&&distance(z,s)<types[z.type].r+4);
    if(z){damageZombie(state,z,s.damage,owner);return false}
    if(state.mode!=='coop'){
      const p=state.players.find(p=>p.id!==s.id&&p.hp>0&&distance(s,p)<14);
      if(p){hurt(state,p,s.damage,rng);if(p.hp===0&&owner)owner.score+=100;return false}
    }
    return true;
  });
  state.hazards=state.hazards.filter(h=>{
    h.delay-=dt;if(h.delay>0)return true;
    if(h.type==='grave'||h.type==='retirement'){
      spawn(state,h.type==='grave'?'walker':'bruteDog',h.x,h.y);
      effect(state,h.x,h.y,h.r,'#b49764');return false;
    }
    const lightning=h.type==='lightning',crash=h.type==='crash';
    effect(state,h.x,h.y,h.r,lightning?'#92dafa':'#ff8e54');
    for(const p of state.players)if(p.hp>0&&distance(p,h)<h.r){
      hurt(state,p,lightning?24:crash?30:21,rng);
      if(lightning){p.stun=1.5;achievement(p,'Struck by lightning')}
      if(crash)p.burn=3;
    }
    for(const z of state.zombies)if(distance(z,h)<h.r){damageZombie(state,z,lightning?42:35);if(lightning)z.stun=state.time+1.8}
    if(crash)for(let i=0;i<5;i++)spawn(state,'burning',h.x+Math.cos(i*1.26)*48,h.y+Math.sin(i*1.26)*48);
    return false;
  });
  state.drops=state.drops.filter(d=>{
    d.life-=dt;
    const p=state.players.find(p=>p.hp>0&&p.hp<100&&distance(p,d)<22);
    if(p)p.hp=Math.min(100,p.hp+35);
    return !p&&d.life>0;
  });
  state.zombies=state.zombies.filter(z=>z.hp>0);
  state.effects=state.effects.filter(e=>(e.life-=dt)>0);
}
export {W,H,weapons,types};
