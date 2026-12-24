"use strict";
const t=require("node:test"),a=require("node:assert/strict"),T=require("../town.js"),L=require("../learn.js"),fs=require("fs");
const real=JSON.parse(fs.readFileSync(__dirname+"/prices.json"));
t("routes link every door and never cross a building",()=>{for(const p of T.PLACES)for(const q of T.PLACES){if(p===q)continue;const path=[p.door,...T.route(p.door,q.door)];a.deepEqual(path.at(-1),q.door);
  for(let i=1;i<path.length;i++)for(let k=0;k<=20;k++){const x=path[i-1][0]+(path[i][0]-path[i-1][0])*k/20,z=path[i-1][1]+(path[i][1]-path[i-1][1])*k/20;for(const o of T.PLACES)a(T.gap([x,z],[o.x,o.z])>o.r+.2,`${p.id}->${q.id} hits ${o.id}`)}}});
t("placing: land, coins, overlaps, moving",()=>{
  const it=T.snapTo("house",60,3,0);a.equal(T.blocked([],it),null);let items=T.add([],it,0);a.equal(T.coins(0,items),60);
  a.throws(()=>T.add(items,it,0),/in the way/);a.throws(()=>T.add(items,T.snapTo("tower",-60,3,0),0),/90 more coins/);
  a.throws(()=>T.add([],T.snapTo("tree",0,0,0),0),/plaza/);a.throws(()=>T.add([],T.snapTo("tree",0,-48,0),0),/road/);a.throws(()=>T.add([],T.snapTo("tree",90,0,0),0),/island/);a.throws(()=>T.add([],T.snapTo("tree",0,-36,0),0),/Bitcoin|way/);
  const moved=T.add(items,T.snapTo("house",62,3,0),0,items[0]);a.equal(moved.length,1);a.equal(T.coins(0,moved),60);
  for(const k in T.SHOP)for(let r=0;r<4;r++){let n=0;for(let x=-78;x<78;x+=4)for(let z=-78;z<78;z+=4)if(!T.blocked([],T.snapTo(k,x,z,r)))n++;a(n>40,k+" "+n)}
  a.deepEqual(T.clean([{k:"zzz",x:1,z:1,r:0},{k:"tree",x:"a",z:1,r:0},null,it]),[it]);a.deepEqual(T.clean(undefined),[]);
});
t("walking never ends inside a building or off the island",()=>{for(let i=0;i<4000;i++){const [x,z]=T.step([],Math.random()*200-100,Math.random()*200-100);a(Math.hypot(x,z)<=T.R.edge);for(const o of T.PLACES)a(T.gap([x,z],[o.x,o.z])>o.r+.2)}});
t("race",()=>{const r=T.race(real.BTCUSD,L.freshCrew().active);a.equal(r.runners.length,5);for(const x of r.runners)a.equal(x.path.length,61);console.log(r.winner,r.runners.map(x=>x.id+" "+x.end))});
