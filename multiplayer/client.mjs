import {createMatch,stepMatch,W,H,zones,weapons,types} from './match.mjs';
const $=id=>document.getElementById(id);
const ctx=$('canvas').getContext('2d');
const keys=new Set(),buttons=new Set(),inputs=new Map();
const modeNames={coop:'Co-op',pvpvz:'PvPvZ',dark:'Dark PvP'};
const colors={walker:'#9dc578',bomber:'#eea650',hound:'#d3a687',bruteDog:'#ff776c',burning:'#ff542c',crow:'#b9a0ff',witch:'#d394ee',revenant:'#ff6978',helicopter:'#8cccf6'};
let socket=null,room=null,players=[],state=null,playing=false,last=0,accumulator=0,lastState=0,lastInput=0;
let aim=0,point=null,shoot=false,touchFire=false;
const defaultRoomServer='wss://deadshift.duckdns.org/rooms';
const status=message=>{$('status').textContent=message};
function send(message){
  if(socket?.readyState===WebSocket.OPEN&&socket.bufferedAmount<120000)socket.send(JSON.stringify(message));
}
function reset(message=''){
  const connection=socket;socket=null;
  if(connection&&connection.readyState<=WebSocket.OPEN)connection.close();
  room=null;players=[];state=null;playing=false;inputs.clear();keys.clear();buttons.clear();
  point=null;shoot=false;touchFire=false;
  $('signaling').hidden=false;$('server-settings').hidden=false;$('lobby').hidden=true;$('game').hidden=true;status(message);
}
function connect(type){
  let endpoint;
  try{
    endpoint=new URL($('endpoint').value.trim()||defaultRoomServer);
    const local=['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname);
    if(endpoint.protocol!=='wss:'&&!(local&&endpoint.protocol==='ws:'&&location.protocol==='http:'))throw Error();
  }catch{status('Enter a valid secure room server URL.');return}
  const code=$('code').value.trim().toUpperCase();
  if(type==='join'&&!/^[A-Z2-9]{6}$/.test(code)){status('Enter the six-character room code.');return}
  if(socket)return;
  status('Connecting…');
  const connection=new WebSocket(endpoint);
  socket=connection;
  connection.onopen=()=>send({type,mode:$('mode').value,code});
  connection.onerror=()=>{if(connection===socket)reset('Could not connect to the room server.')};
  connection.onclose=()=>{if(connection===socket)reset('Disconnected from the room server.')};
  connection.onmessage=event=>{
    if(connection!==socket)return;
    let data;
    try{data=JSON.parse(event.data)}catch{return}
    if(data.type==='error'){reset(data.message);return}
    if(data.type==='ended'){reset(data.message);return}
    if(data.type==='joined'){
      room=data;$('signaling').hidden=true;$('server-settings').hidden=true;$('lobby').hidden=false;$('roomCode').textContent=data.code;
      $('start').hidden=data.id!==data.host;status('');return;
    }
    if(!room)return;
    if(data.type==='roster'){
      players=data.players;
      $('roster').textContent=modeNames[room.mode]+' · '+players.length+'/4 players';
      if(state)state.players=state.players.filter(p=>players.includes(p.id));
    }else if(data.type==='start'){
      playing=true;last=performance.now();accumulator=0;lastInput=0;lastState=0;
      if(room.host===room.id){
        state=createMatch(room.mode,players);
        if(room.mode==='dark')for(const player of state.players)player.gun=Math.floor(Math.random()*weapons.length);
      }
      $('lobby').hidden=true;$('game').hidden=false;
    }else if(data.type==='input'&&room.host===room.id){
      inputs.set(data.id,{...data,time:performance.now()});
    }else if(data.type==='state'&&room.host!==room.id){
      if(Array.isArray(data.state?.players)&&Array.isArray(data.state?.zombies))state=data.state;
    }
  };
}
$('create').onclick=()=>connect('create');$('join').onclick=()=>connect('join');
$('start').onclick=()=>send({type:'start'});
$('leave').onclick=$('quit').onclick=()=>reset();
addEventListener('keydown',e=>{
  if(!playing)return;
  if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();
  keys.add(e.code);
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',()=>{keys.clear();buttons.clear();shoot=touchFire=false});
function press(button,on,off){
  button.addEventListener('pointerdown',e=>{button.setPointerCapture(e.pointerId);on()});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,off);
}
for(const button of document.querySelectorAll('[data-move]')){
  const key=button.dataset.move;
  press(button,()=>buttons.add(key),()=>buttons.delete(key));
}
press($('fire'),()=>{touchFire=true},()=>{touchFire=false});
function aimAt(e){
  const r=$('canvas').getBoundingClientRect();
  point={x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height};
}
$('canvas').addEventListener('pointermove',aimAt);
$('canvas').addEventListener('pointerdown',aimAt);
press($('canvas'),()=>{shoot=true},()=>{shoot=false});
function input(){
  const local=state?.players.find(p=>p.id===room.id);
  if(local&&point)aim=Math.atan2(point.y-local.y,point.x-local.x);
  const down=(primary,secondary,touch)=>keys.has(primary)||keys.has(secondary)||buttons.has(touch);
  return {x:Number(down('KeyD','ArrowRight','right'))-Number(down('KeyA','ArrowLeft','left')),
    y:Number(down('KeyS','ArrowDown','down'))-Number(down('KeyW','ArrowUp','up')),aim,fire:shoot||touchFire||keys.has('Space')};
}
function circle(x,y,r,fill){
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
}
function ring(x,y,r,stroke){
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke();
}
function text(s,x,y,color='#faebd5'){
  ctx.font='bold 14px system-ui';ctx.fillStyle=color;ctx.textAlign='center';ctx.fillText(s,x,y);
}
function render(){
  ctx.fillStyle='#17292a';ctx.fillRect(0,0,W,H);
  for(let x=0;x<W;x+=48)for(let y=0;y<H;y+=45){
    ctx.fillStyle=(x/48+y/45)%2?'#213630':'#1b2d2b';ctx.fillRect(x,y,46,43);
  }
  for(const zone of state.mode==='dark'?[]:zones){circle(zone.x,zone.y,zone.r,'#603c324e');ring(zone.x,zone.y,zone.r,'#c8855577');text(zone.name,zone.x,zone.y-zone.r-8,'#f4c28d')}
  for(const d of state.drops){circle(d.x,d.y,10,'#347b60');text('+',d.x,d.y+5)}
  for(const h of state.hazards){circle(h.x,h.y,h.r,h.type==='lightning'?'#67c6fd33':'#ff9a4744');ring(h.x,h.y,h.r,h.type==='lightning'?'#8edbff':'#ffb36e');text(h.type==='crash'?'HELI CRASH':h.type.toUpperCase(),h.x,h.y+4)}
  for(const e of state.effects)ring(e.x,e.y,Math.max(3,e.r*(1-e.life/.35)),e.color);
  for(const z of state.zombies){
    const r=types[z.type]?.r||10;
    circle(z.x,z.y,r,colors[z.type]||'#cfc');
    circle(z.x-r*.27,z.y-r*.25,2,'#252119');circle(z.x+r*.27,z.y-r*.25,2,'#252119');
    if(z.type==='witch'||z.type==='revenant'||z.type==='helicopter')text(z.source?z.source+' Revenant':z.type.toUpperCase(),z.x,z.y-r-6);
  }
  for(const s of state.shots)circle(s.x,s.y,2.7,'#ffdb72');
  for(const p of state.players){
    if(p.hp<=0){text('Down',p.x,p.y);continue}
    circle(p.x,p.y,12,p.id===room.id?'#57e8ff':'#e4ba75');
    ring(p.x,p.y,15,p.burn>0?'#ff804c':p.stun>0?'#a5dfff':'#13232d');
    ctx.strokeStyle='#f5e0ac';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(p.x,p.y);
    ctx.lineTo(p.x+Math.cos(p.aim||0)*22,p.y+Math.sin(p.aim||0)*22);ctx.stroke();
    text(p.name,p.x,p.y-19);
  }
  const p=state.players.find(p=>p.id===room.id);
  if(p&&(state.weather==='dark'||state.weather==='fog')){
    const dark=state.weather==='dark',radius=dark?144:215;
    const light=ctx.createRadialGradient(p.x,p.y,24,p.x,p.y,radius);
    light.addColorStop(0,'transparent');light.addColorStop(1,dark?'#000e':'#a9bfd7ba');
    ctx.fillStyle=light;ctx.fillRect(0,0,W,H);
  }
  if(state.weather==='snow'||state.weather==='thunderstorm'){
    const rain=state.weather==='thunderstorm';
    for(let i=0;i<48;i++){
      const x=(i*107+state.time*(rain?51:20))%W,y=(i*i*31+state.time*(rain?310:48))%H;
      ctx.fillStyle=rain?'#9ad8fb73':'#f1faffb0';ctx.fillRect(x,y,rain?1:2,rain?9:2);
    }
  }
  const achievement=p?.achievements.at(-1);
  const leaderboard=state.players.map(p=>p.name+' '+p.score).join(' · ');
  const hud=[modeNames[state.mode],'Wave '+state.wave,state.weather,
    p?.hp>0?'HP '+Math.ceil(p.hp)+' · '+weapons[p.gun]?.name:p?'Down · '+Math.max(0,Math.ceil(p.respawn))+'s':'',
    leaderboard,achievement?'Achievement: '+achievement:''].filter(Boolean).join(' | ');
  if($('hud').textContent!==hud)$('hud').textContent=hud;
  if(state.ended){ctx.fillStyle='#000b';ctx.fillRect(0,0,W,H);text('Squad overrun. Leave the match to host again.',W/2,H/2)}
}
function loop(now){
  requestAnimationFrame(loop);
  if(!playing||!room)return;
  const dt=Math.min(.1,Math.max(0,(now-last)/1000));last=now;
  const local=input();
  if(room.id===room.host&&state){
    inputs.set(room.id,local);accumulator+=dt;
    while(accumulator>=1/60){
      for(const [id,value] of inputs)if(value.time&&now-value.time>650)inputs.delete(id);
      stepMatch(state,inputs,1/60);accumulator-=1/60;
    }
    if(now-lastState>=65){send({type:'state',state});lastState=now}
  }else if(now-lastInput>=33){send({type:'input',...local});lastInput=now}
  if(state)render();
}
requestAnimationFrame(loop);
