"use strict";
const t=require("node:test"),a=require("node:assert/strict"),L=require("../learn.js"),D=require("../deck.js"),fs=require("fs");
const H=36e5,real=JSON.parse(fs.readFileSync(__dirname+"/prices.json"));
const bars=(ps)=>ps.map((c,i)=>({t:i*H,o:i?ps[i-1]:c,h:Math.max(c,i?ps[i-1]:c)*1.001,l:Math.min(c,i?ps[i-1]:c)*.999,c,v:1}));
const flat=(n,p=100)=>Array.from({length:n},(_,i)=>p+(i%2)*.2);
const tr=(o)=>({side:1,entry:100,exit:99,openT:60*H,closeT:64*H,won:false,why:"signal",leverage:3,...o});
t("review names each mistake",()=>{
  a.equal(L.review(tr({leverage:1000,why:"liquidated"}),[]).tag,"leverage");
  const up=Array.from({length:61},(_,i)=>90+i/6),dn=Array.from({length:61},(_,i)=>110-i/6);
  a.equal(L.review(tr({}),bars([...dn,99.8,99.6,99.3,99,98.9,98.8])).tag,"against");
  a.equal(L.review(tr({}),bars([...up,99.8,99.6,99.3,99,98.9,98.8])).tag,"fair");
  a.equal(L.review(tr({why:"stop"}),bars([...up,99.8,99.6,99.3,99,100,102])).tag,"tight");
  a.equal(L.review(tr({}),bars([...up,103,104,102,99,98])).tag,"gaveback");
  a.equal(L.review(tr({won:true,exit:103}),bars([...up,101,102,102.5,103,103])).tag,"clean");
  a.equal(L.review(tr({won:true,exit:101}),bars([...up,96,95,97,101,101])).tag,"lucky");
  a.equal(L.review(tr({won:true,exit:101}),bars([...up,100.2,100.5,100.7,101,104,106])).tag,"early");
  a.equal(L.review(tr({}),bars(flat(20))),null);
});
const T=(id,r,x={})=>({id,name:id,trades:12,wins:5,r,early:r/2,late:r/2,...x});
t("promote swaps one, needs a clear gap, and never empties the desk",()=>{
  const c={active:["a","b","c","d","e"],chief:null};
  let p=L.promote(c,[T("x",5),T("y",4),T("a",3),T("b",1),T("c",0),T("d",-1),T("e",-3)],1);a.deepEqual(p.active,["a","b","c","d","x"]);a.equal(p.chief,"x");a.equal(p.moves.length,3);
  p=L.promote(c,[T("x",1),T("a",.5),T("b",0),T("c",0),T("d",0),T("e",-1)],1);a.deepEqual(p.active,c.active);a.equal(p.moves.length,0);
  p=L.promote(c,[T("x",9,{trades:2}),T("a",1),T("b",0),T("c",0),T("d",0),T("e",-9)],1);a.deepEqual(p.active,c.active);
  p=L.promote({...c,chief:"e"},[T("x",5),T("a",3),T("b",1),T("c",0),T("d",-1),T("e",-3)],1);a(p.active.includes("x")&&p.chief!=="e");
});
t("study on real prices: once a day, stable, sane",()=>{
  const now=Date.now(),b={...real,ETH:real.BTCUSD.map(x=>({...x})).reverse().map((x,i)=>({...x,o:x.c,c:x.o,t:real.BTCUSD[i].t}))};
  const s=L.study(L.freshCrew(),b,now);a.equal(s.crew.active.length,5);a.equal(new Set(s.crew.active).size,5);a.equal(s.table.length,L.POOL.length);
  console.log(s.table.map(x=>`${x.id} ${x.trades} ${x.r}`).join(" | "));console.log(s.crew.log.map(x=>x.text),s.school.notes.map(n=>n.title+": "+n.why));
  const again=L.study(s.crew,b,now+1000);a.equal(again.changed,false);a.deepEqual(again.crew,s.crew);
  const few=L.study(L.freshCrew(),{BTCUSD:real.BTCUSD},now);a.equal(few.changed,false);a(few.table.length);
  a.equal(L.study(L.freshCrew(),{},now).school,null);
  for(const v of s.school.reviews)a(L.TAGS[v.tag]&&!/NaN|undefined/.test(v.what));
});
t("a learned rule changes the next card",()=>{
  const seen={plain:0,taught:0};for(let k=300;k<500;k+=3)for(const s of["BTCUSD","XAUUSD"]){const w=real[s].slice(0,k),c=D.makeCard(s,w),r=D.makeCard(s,w,{...L.freshCrew(),rules:{trend:true,wider:true,sooner:true}});a(c.slPct<r.slPct);if(c.call)seen.plain++;if(c.call&&!r.call)seen.taught++;if(r.call)a(Math.abs(r.tpPct-r.slPct)<.02)}a(seen.taught>0&&seen.taught<seen.plain);
  const ch=D.makeCard("BTCUSD",real.BTCUSD,{...L.freshCrew(),chief:"supertrend"});a.equal(ch.votes.length,5);a.equal(ch.votes.filter(v=>v.chief).length,1);
});
t("ranks",()=>{const b=(tr,r,lev=3)=>({id:"q",name:"Q",risk:{leverage:lev},live:{trades:tr,realised:r}});
  a.deepEqual([b(0,0),b(5,1),b(15,1),b(30,1),b(6,-1),b(20,-1),b(50,99,410)].map(x=>L.botRank(x).title),["Trainee","Agent","Senior","Chief","On notice","Benched","Benched"]);
  a.equal(L.rankMoves([b(5,1)],{},1).moves.length,0);a.equal(L.rankMoves([b(5,1)],{q:2},1).moves[0].dir,"up");a.equal(L.rankMoves([b(6,-1)],{q:3},1).moves[0].dir,"down")});
t("bot trades and tune-up",()=>{
  const x=L.botTrades({bot:{risk:{leverage:3}},history:[{id:1,side:"long",entry:46429,exit:47953,openTime:1797971425769,closeTime:1797983115191,leverage:3,pnl:.17,reason:"bot"},{id:2}]});a.equal(x.length,1);a(L.review(x[0],real.BTCUSD));
  const u=L.tuneUp({templateId:"supertrend",params:{period:10,mult:3},risk:{amount:40,leverage:410,slPct:.2,tpPct:0}},real.BTCUSD);a(u.leverage===10);a.equal(typeof u.better,"boolean");
  a.equal(L.tuneUp({templateId:"zzz",params:{},risk:{}},real.BTCUSD),null);
  a.equal(L.ownTrades([{leverage:1000,pnl:-5,reason:"liquidated"},{leverage:3,pnl:1}]).length,2)});
