"use strict";
const t=require("node:test"),a=require("node:assert/strict"),D=require("../deck.js");
const M5=3e5,T=1798000260000; // a minute into a bar
const T0=Math.floor(T/M5)*M5;
const bar=(k,o,h,l,c)=>({t:T0+k*M5,o,h,l,c});
const card=(call)=>({symbol:"BTCUSD",call,slPct:1,tpPct:1.5});
const mk=(call,side,plays=[])=>D.decide(card(call),side,"normal",1000,plays,100,T,true);
t("size: stop costs exactly the chosen risk, never over 10x in total",()=>{
  const s=D.size(card(1),"normal",1000); a.equal(s.loss,10);
  const p=mk(1,1); a.ok(Math.abs(D.outcome(p,1,[bar(1,100,100,98.9,99)],T+M5).pnl+10)<.02);
  const tight={symbol:"X",call:1,slPct:.05,tpPct:.1}; a.equal(D.size(tight,"bold",1000).lev,10);
  a.throws(()=>D.decide(tight,1,"bold",1000,[{side:1,you:null,notional:10000}],100,T));
  a.equal(D.decide(tight,0,"bold",1000,[{side:1,you:null,notional:10000}],100,T).side,0);
});
t("stop beats target in the same bar; gaps fill worse; opening bar uses only its close",()=>{
  const p=mk(1,1);
  a.equal(D.outcome(p,1,[bar(1,100,102,98,100)],T+2*M5).why,"stop");
  a.equal(D.outcome(p,1,[bar(1,97,97.5,96,97)],T+2*M5).exit,97);
  a.equal(D.outcome(p,1,[bar(0,100,105,90,100)],T+M5),null);
  a.equal(D.outcome(p,-1,[bar(1,100,100.2,98.4,99)],T+2*M5).why,"target");
});
t("closes after 24 hours at the last price before the limit",()=>{
  const r=D.outcome(mk(1,1),1,[bar(1,100,100.5,99.5,100.4),bar(400,90,90,90,90)],T+D.HOLD+1); a.equal(r.why,"24 hours up"); a.equal(r.exit,100.4);
});
t("pass, flip, take and sit out are compared to the desk",()=>{
  const down=[bar(1,100,100,98,98.2)],n=T+2*M5;
  const pass=D.settle(mk(1,0),down,n); a.equal(pass.you.pnl,0); a.ok(pass.desk.pnl<0); a.ok(D.beat(pass)); a.equal(D.points(pass),25);
  const flip=D.settle(mk(1,-1),down,n); a.ok(flip.you.pnl>0&&D.beat(flip));
  const take=D.settle(mk(1,1),down,n); a.deepEqual(take.you,take.desk); a.ok(!D.beat(take));
  const sit=mk(0,0); a.ok(!D.isOpen(sit)); a.equal(D.points(sit),15);
  const any=D.settle(mk(0,1),down,n); a.equal(any.action,"went anyway"); a.equal(any.desk.pnl,0); a.ok(any.you.pnl<0); a.equal(D.points(any),5);
});
t("closing early keeps the desk's trade running",()=>{
  let p=D.closeEarly(mk(1,1),100.5,T+M5); a.ok(D.isOpen(p)); p=D.settle(p,[bar(3,100,100,98,98)],T+4*M5);
  a.equal(p.you.why,"closed early"); a.equal(p.desk.why,"stop");
});
t("bigger or more trades never earn points",()=>{
  const n=T+2*M5,b=[bar(1,100,102,99.9,101.8)];
  const small=D.settle(D.decide(card(1),1,"small",1000,[],100,T,false),b,n),bold=D.settle(D.decide(card(1),1,"bold",1000,[],100,T,false),b,n);
  a.equal(D.points(small),0); a.equal(D.points(bold),0);
});
t("a market is redealt only when settled and 4 hours old",()=>{
  const p=mk(0,0); a.ok(!D.canDeal("BTCUSD",[p],T+36e5)); a.ok(D.canDeal("BTCUSD",[p],T+5*36e5)); a.ok(!D.canDeal("BTCUSD",[mk(1,1)],T+5*36e5));
});
t("score adds up",()=>{ const s=D.score([]); a.equal(s.you,1000); a.equal(s.title,"Rookie"); a.equal(s.badges.length,7); });
t("Vembit's test can lower a verdict but not raise it",()=>{
  const good={returnPct:9,trades:80,maxDrawdownPct:5,profitFactor:1.4},bad={...good,returnPct:-3};
  a.equal(D.secondOpinion({verdict:"tweak",why:["x"]},good).verdict,"tweak"); a.equal(D.secondOpinion({verdict:"make",why:[]},bad).verdict,"bin");
});
const walk=(n,drift,seed)=>{let p=100,s=seed;const r=()=>(s=(s*16807)%2147483647)/2147483647;const o=[];for(let i=0;i<n;i++){const op=p;p*=1+(r()-.5)*.01+drift;o.push({t:T0-(n-i)*36e5,o:op,h:Math.max(op,p)*1.002,l:Math.min(op,p)*.998,c:p})}return o};
t("cards and forge hold together on made-up prices",()=>{
  const seen=new Set();
  for(let s=1;s<30;s++){const c=D.makeCard("BTCUSD",walk(500,(s%3-1)*.0008,s*7919));seen.add(c.call);a.ok(c.pro.length&&c.con.length);a.ok(c.slPct>0);if(c.call){a.ok(c.agree>=3);a.ok(!(c.past.trades>=3&&c.past.profitFactor<1))}a.ok(!/NaN|undefined/.test(JSON.stringify([c.pro,c.con])))}
  a.equal(seen.size,3);
  for(const st of Object.keys(D.STYLES)){const f=D.forge(walk(1500,.0004,99991),st,"steady");a.equal(f.bots.length,3);for(const b of f.bots)a.ok(["make","tweak","bin"].includes(b.verdict)&&b.path.length>10)}
});
t("binning the same bot twice counts once",()=>{const f={verdict:"bin",action:"bin",bot:"a",symbol:"X"};a.equal(D.score([],[f,f]).xp,10);a.equal(D.score([],[f,{...f,symbol:"Y"}]).xp,20)});
