import {createServer} from 'node:http';
import {randomInt,randomUUID} from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';

const modes=new Set(['coop','pvpvz','dark']);
const rooms=new Map();
const origins=new Set((process.env.ALLOWED_ORIGINS||'https://xd3vq.github.io').split(',').map(value=>value.trim()));
const app=createServer((request,response)=>{
  response.writeHead(request.url==='/health'?200:404,{'Content-Type':'text/plain'});
  response.end(request.url==='/health'?'ok':'Not found');
});
const gateway=new WebSocketServer({
  server:app,path:'/rooms',maxPayload:65536,perMessageDeflate:false,
  verifyClient:({origin})=>origins.has(origin)
});
const send=(peer,message)=>{
  if(peer.readyState===WebSocket.OPEN&&peer.bufferedAmount<256000)peer.send(JSON.stringify(message));
};
function broadcast(room,message,except){
  for(const peer of room.peers)if(peer!==except)send(peer,message);
}
function roster(room){
  broadcast(room,{type:'roster',players:[...room.peers].map(peer=>peer.id),host:room.host.id});
}
function roomCode(){
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do{code=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('')}while(rooms.has(code));
  return code;
}
gateway.on('connection',peer=>{
  if(gateway.clients.size>100){peer.close(1013,'Server busy');return}
  peer.id=randomUUID();peer.alive=true;
  let room=null,windowStart=Date.now(),count=0;
  peer.on('pong',()=>{peer.alive=true});
  peer.on('error',()=>peer.terminate());
  peer.on('message',(raw,isBinary)=>{
    const now=Date.now();
    if(now-windowStart>=1000){windowStart=now;count=0}
    if(++count>72){peer.close(1008,'Too many messages');return}
    if(isBinary)return;
    let data;
    try{data=JSON.parse(raw.toString())}catch{return}
    if(!data||typeof data!=='object')return;
    if(!room){
      if(data.type==='create'&&modes.has(data.mode)&&rooms.size<25){
        const code=roomCode();room={code,mode:data.mode,host:peer,peers:new Set([peer]),started:false};rooms.set(code,room);
      }else if(data.type==='join'&&typeof data.code==='string'){
        const target=rooms.get(data.code.toUpperCase());
        if(!target||target.started||target.peers.size>=4){send(peer,{type:'error',message:'Room unavailable or full.'});return}
        room=target;room.peers.add(peer);
      }else{send(peer,{type:'error',message:'Could not create a room.'});return}
      send(peer,{type:'joined',id:peer.id,code:room.code,mode:room.mode,host:room.host.id});roster(room);return;
    }
    if(data.type==='start'&&peer===room.host&&!room.started){
      room.started=true;broadcast(room,{type:'start'});
    }else if(data.type==='input'&&room.started&&peer!==room.host){
      const {x,y,aim,fire}=data;
      if([x,y,aim].every(Number.isFinite)&&typeof fire==='boolean'){
        send(room.host,{type:'input',id:peer.id,x:Math.max(-1,Math.min(1,x)),y:Math.max(-1,Math.min(1,y)),aim,fire});
      }
    }else if(data.type==='state'&&room.started&&peer===room.host&&data.state&&typeof data.state==='object'){
      broadcast(room,{type:'state',state:data.state},peer);
    }
  });
  peer.on('close',()=>{
    if(!room)return;
    room.peers.delete(peer);
    if(peer===room.host){
      rooms.delete(room.code);
      for(const guest of room.peers){send(guest,{type:'ended',message:'The host left the match.'});guest.close(1000)}
    }else if(rooms.has(room.code))roster(room);
  });
});
const heartbeat=setInterval(()=>{
  for(const peer of gateway.clients){if(!peer.alive)peer.terminate();else{peer.alive=false;peer.ping()}}
},15000);
heartbeat.unref();
app.listen(Number(process.env.PORT||8787),process.env.BIND||'127.0.0.1');
