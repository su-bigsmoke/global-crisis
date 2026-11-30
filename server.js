import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true }, pingInterval: 25000, pingTimeout: 20000 });
const PORT = process.env.PORT || 3000;

const teams = [
  { id:'WATO', name:'Western Atlantic Treaty Organisation', short:'WATO', color:'#4f8df7', side:'defence', description:'Atlantic security and diplomatic coordination' },
  { id:'EAC', name:'Eastern Accord Coalition', short:'EAC', color:'#d5a33b', side:'defence', description:'Industrial capacity and coordinated logistics' },
  { id:'SCC', name:'Southern Cooperation Compact', short:'SCC', color:'#e07845', side:'defence', description:'Resource networks and diplomatic independence' },
  { id:'CEC', name:'Continental Eurasian Council', short:'CEC', color:'#22a58b', side:'defence', description:'Strategic geography and energy influence' },
  { id:'FTM', name:'Free Territories Movement', short:'FTM', color:'#d65b62', side:'network', description:'Decentralised anti-establishment network' },
  { id:'PLF', name:"People's Liberation Front", short:'PLF', color:'#a77be8', side:'network', description:'Fragmented transnational revolutionary network' }
];
const territorySeed = [
 ['B1','Frostgate','WATO',660,198],['B2','Highmere','WATO',805,198],['B3','Norrvik','WATO',588,307],['B4','Kaldor Basin','WATO',733,307],['B5','Sable Coast','WATO',878,307],
 ['W1','Westhaven','SCC',428,430],['W2','Greyford','SCC',552,483],['W3','Dunmoor','SCC',428,577],['W4','Copperline','SCC',552,628],['W5','Lantern Falls','SCC',458,735],
 ['E1','Daybreak','EAC',1037,430],['E2','Eastwatch','EAC',914,483],['E3','Amberfield','EAC',1037,550],['E4','Silversten','EAC',914,628],['E5','Tidewater','EAC',1045,693],['E6','Morrow Heights','EAC',978,808],
 ['S1','Ember Isles','CEC',733,503],['S2','Coralport','CEC',660,642],['S3','Redplain','CEC',806,642],['S4','Saltmarch','CEC',617,772],['S5','Southreach','CEC',733,839],['S6','Tamarind Bay','CEC',850,772]
];
const edges = [
 ['B1','B2'],['B1','B3'],['B1','B4'],['B2','B4'],['B2','B5'],['B3','B4'],['B4','B5'],
 ['W1','W2'],['W1','W3'],['W2','W3'],['W2','W4'],['W3','W4'],['W3','W5'],['W4','W5'],
 ['E1','E2'],['E1','E3'],['E2','E3'],['E2','E4'],['E3','E5'],['E4','E5'],['E4','E6'],['E5','E6'],
 ['S1','S2'],['S1','S3'],['S2','S3'],['S2','S4'],['S3','S5'],['S3','S6'],['S4','S5'],['S5','S6'],
 ['B3','W1'],['B3','W2'],['B4','S1'],['B5','E2'],['B5','E1'],['W2','S1'],['W5','S4'],['E4','S3'],['E6','S6']
];
const clone = x => JSON.parse(JSON.stringify(x));
function newGame(hostId, hostName) {
 const territories = territorySeed.map(([id,name,region,x,y])=>({id,name,region,x,y,owner:region,stability:72,pressure:8,investigation:0,infra:65,contested:false}));
 const players = [{id:hostId,name:hostName,team:null,connected:true,ap:2,ready:false}];
 return {id:Math.random().toString(36).slice(2,8).toUpperCase(),hostId,phase:'lobby',round:1,epoch:1,players,territories,edges,teams,alliances:[],treaties:[],messages:[],events:[{round:0,text:'Crisis watch established. Organisations are assembling their delegations.'}],scores:{},influence:{FTM:0,PLF:0},lastAction:null,createdAt:Date.now()};
}
let game = null;
function publicState(){ return game ? clone(game) : null; }
function emit(){ if(game) io.to(game.id).emit('state',publicState()); }
function addEvent(text){ game.events.unshift({round:game.round,text,at:Date.now()}); game.events=game.events.slice(0,30); }
function teamFor(id){return teams.find(t=>t.id===id);}
function playerFor(id){return game?.players.find(p=>p.id===id);}
function actionCost(player,cost=1){ if(game.phase!=='active') throw Error('The match is not active.'); if(!player?.team) throw Error('Choose an organisation first.'); if(player.ap<cost) throw Error('Not enough action points this round.'); player.ap-=cost; }
function score(){
 const result={}; for(const t of teams){const owned=game.territories.filter(x=>x.owner===t.id);if(t.side==='defence'){result[t.id]=owned.reduce((n,x)=>n+x.stability*.35+x.infra*.15+x.investigation*.2+(100-x.pressure)*.3,0);}else{result[t.id]=(game.influence[t.id]||0)+game.territories.reduce((n,x)=>n+x.pressure*.12+(100-x.stability)*.08,0);}}
 return result;
}
function resolveRound(){
 if(game.phase!=='active') throw Error('Match is not active.');
 const before=Object.fromEntries(game.territories.map(t=>[t.id,t.pressure]));
 game.edges.forEach(([a,b])=>{const A=game.territories.find(t=>t.id===a),B=game.territories.find(t=>t.id===b);if(!A||!B)return;if(before[a]>=65&&before[b]<before[a])B.pressure=Math.min(100,B.pressure+2);if(before[b]>=65&&before[a]<before[b])A.pressure=Math.min(100,A.pressure+2);});
 game.territories.forEach(t=>{ if(t.pressure>0 && t.stability<45) t.pressure=Math.min(100,t.pressure+3); if(t.investigation>=60) t.pressure=Math.max(0,t.pressure-8); });
 game.round++; game.epoch=Math.ceil(game.round/3);
 game.players.forEach(p=>{p.ap=2;});
 const eventPool=['A regional summit opens a diplomatic channel. Treaty proposals remain available.','A communications disruption delays intelligence reports.','An international relief package improves public confidence.','A market shock puts pressure on regional resources.','An independent inquiry increases scrutiny of covert activity.'];
 const event=eventPool[(game.round*7+game.players.length*3)%eventPool.length]; addEvent(`Round ${game.round}: ${event}`);
 if(game.round>12){game.phase='finished';const s=score();const ranked=Object.entries(s).sort((a,b)=>b[1]-a[1]);game.winner=ranked[0][0];addEvent(`Match concluded. ${game.winner} leads the final organisation score.`);} 
}
io.on('connection', socket=>{
 socket.emit('state',publicState());
 socket.on('createGame',({name},cb)=>{if(game && game.phase!=='finished'){cb?.({error:'A match is already running on this prototype server.'});return;}game=newGame(socket.id,(name||'Commander').slice(0,24));socket.join(game.id);cb?.({ok:true});emit();});
 socket.on('joinGame',({code,name},cb)=>{if(!game||game.id!==String(code||'').toUpperCase()){cb?.({error:'Match code not found.'});return;}if(game.phase!=='lobby'){cb?.({error:'This match has already started.'});return;}if(game.players.length>=10){cb?.({error:'This match is full.'});return;}const p={id:socket.id,name:(name||'Player').slice(0,24),team:null,connected:true,ap:2,ready:false};game.players.push(p);socket.join(game.id);cb?.({ok:true});emit();});
 socket.on('reconnectGame',({code,name},cb)=>{if(!game||game.id!==String(code||'').toUpperCase()){cb?.({error:'Match not found.'});return;}let p=game.players.find(x=>x.name===(name||'')&&!x.connected);if(!p){cb?.({error:'No disconnected player with that name.'});return;}p.id=socket.id;p.connected=true;socket.join(game.id);cb?.({ok:true});emit();});
 socket.on('chooseTeam',({team},cb)=>{try{const p=playerFor(socket.id);if(game.phase!=='lobby')throw Error('Teams are locked after launch.');if(!teamFor(team))throw Error('Unknown organisation.');if(game.players.filter(x=>x.id!==socket.id&&x.team===team).length>=2)throw Error('That organisation has reached its two-player MVP limit.');p.team=team;emit();cb?.({ok:true});}catch(e){cb?.({error:e.message});}});
 socket.on('startGame',(_,cb)=>{try{if(socket.id!==game?.hostId)throw Error('Only the host can start the match.');if(game.players.length<6)throw Error('The MVP requires six human players.');if(game.players.some(p=>!p.team))throw Error('Every player must choose an organisation.');if(teams.some(t=>!game.players.some(p=>p.team===t.id)))throw Error('Every organisation must have at least one player.');game.phase='active';addEvent('The crisis begins. All organisations are now active.');emit();cb?.({ok:true});}catch(e){cb?.({error:e.message});}});
 socket.on('action',({type,target},cb)=>{try{const p=playerFor(socket.id);const t=game.territories.find(x=>x.id===target);if(!t)throw Error('Unknown territory.');actionCost(p,1);if(type==='investigate'){if(teamFor(p.team).side!=='defence')throw Error('Only defence organisations can investigate.');t.investigation=Math.min(100,t.investigation+25);t.pressure=Math.max(0,t.pressure-5);}
 else if(type==='stabilise'){if(teamFor(p.team).side!=='defence')throw Error('Only defence organisations can stabilise territories.');t.stability=Math.min(100,t.stability+18);}
 else if(type==='fortify'){if(teamFor(p.team).side!=='defence')throw Error('Only defence organisations can fortify territories.');t.infra=Math.min(100,t.infra+15);}
 else if(type==='influence'){if(teamFor(p.team).side!=='network')throw Error('Only network factions can apply pressure.');t.pressure=Math.min(100,t.pressure+14);t.stability=Math.max(0,t.stability-5);game.influence[p.team]=(game.influence[p.team]||0)+14;}
 else if(type==='organise'){if(teamFor(p.team).side!=='network')throw Error('Only network factions can organise influence.');t.investigation=Math.max(0,t.investigation-8);}
 else throw Error('Unknown action.');game.lastAction={player:p.name,team:p.team,type,target,round:game.round};addEvent(`${p.name} (${p.team}) completed ${type} in ${t.name}.`);emit();cb?.({ok:true});}catch(e){cb?.({error:e.message});}});
 socket.on('treaty',({to,kind,text},cb)=>{try{const p=playerFor(socket.id);if(!p?.team||!teamFor(to)||to===p.team)throw Error('Choose another valid organisation.');const treaty={id:Math.random().toString(36).slice(2,8),from:p.team,to,kind:kind||'Non-aggression',text:(text||'').slice(0,180),status:'proposed',round:game.round,proposer:p.name};game.treaties.unshift(treaty);addEvent(`${p.team} proposed a ${treaty.kind} agreement to ${to}.`);emit();cb?.({ok:true});}catch(e){cb?.({error:e.message});}});
 socket.on('treatyDecision',({id,accept},cb)=>{try{const treaty=game.treaties.find(x=>x.id===id);const p=playerFor(socket.id);if(!treaty||treaty.to!==p.team||treaty.status!=='proposed')throw Error('Treaty cannot be changed by this player.');treaty.status=accept?'active':'rejected';addEvent(`${p.team} ${accept?'accepted':'rejected'} a treaty with ${treaty.from}.`);emit();cb?.({ok:true});}catch(e){cb?.({error:e.message});}});
 socket.on('chat',({text,channel,to},cb)=>{try{const p=playerFor(socket.id);if(!p)throw Error('Player not found.');const msg={id:Math.random().toString(36).slice(2),name:p.name,team:p.team,text:String(text||'').slice(0,400),channel:channel==='private'?'private':'global',to:to||null,at:Date.now()};if(!msg.text.trim())throw Error('Message is empty.');game.messages.push(msg);game.messages=game.messages.slice(-100);if(msg.channel==='private'){const recipients=game.players.filter(x=>x.team===p.team||x.team===to);recipients.forEach(x=>io.to(x.id).emit('privateMessage',msg));}else io.to(game.id).emit('message',msg);cb?.({ok:true});}catch(e){cb?.({error:e.message});}});
 socket.on('endRound',(_,cb)=>{try{if(socket.id!==game?.hostId)throw Error('Only the host can advance the round.');resolveRound();emit();cb?.({ok:true});}catch(e){cb?.({error:e.message});}});
 socket.on('disconnect',()=>{if(game){const p=playerFor(socket.id);if(p){p.connected=false;emit();}}});
});
app.get('/health',(req,res)=>res.json({ok:true,service:'global-crisis',version:'0.1.0'}));
app.use(express.static(path.join(__dirname,'dist')));
app.get(/.*/,(req,res)=>res.sendFile(path.join(__dirname,'dist','index.html')));
server.listen(PORT,'0.0.0.0',()=>console.log(`GLOBAL CRISIS listening on ${PORT}`));
