import {test} from "node:test";
import assert from "node:assert/strict";
import {EngineRegistry,compose,runOrchestration,branchOrchestration,tick,initialize} from "../src/orchestrator.mjs";
import {createWaterRegistry,waterPlan,runWater,branchWater,waterDefaults} from "../src/orchestration-engines.mjs";
import {runThermalOrchestration} from "../src/thermal-orchestration.mjs";
import {feedbackDefaults,simulateFeedback} from "../src/cosimulation.mjs";
test("auto-select engines, connect ports, order stages and declare delayed feedback",()=>{
 const r=createWaterRegistry(),p=waterPlan(waterDefaults,r);
 assert.deepEqual(p.order,["demand","supply","storage"]);
 assert.equal(p.links.length,3);assert.equal(p.links.filter(x=>x.delay===1).length,1);
 assert.equal(p.nodes.find(x=>x.id==="storage").engine,"reservoir");
 const j=runOrchestration(r,p);assert.equal(j.status,"completed");assert.equal(j.checkpoints.length,31);
 for(const c of j.checkpoints){
  const s=c.states.storage;assert.ok(s.storage>=0);assert.equal(s.storage+s.supplied,1000+s.inflowTotal);
  assert.equal(s.supplied+s.deficit,c.states.demand.requestedTotal);
 }
 assert.deepEqual(j.checkpoints.at(-1).states.storage,{deficit:0,inflowTotal:1400,storage:100,supplied:2300});
});
test("delayed and instantaneous messages respect source tick; deterministic branch",()=>{
 const j=runWater(),b=branchWater(j,10,.8);
 assert.deepEqual(j.checkpoints.slice(0,11),b.checkpoints.slice(0,11));
 assert.equal(b.checkpoints.at(-1).states.storage.storage,280);
 assert.equal(b.parent.receipt,j.receipt);assert.equal(runWater().receipt,j.receipt);
 for(const c of j.checkpoints.slice(1))for(const m of c.messages)assert.equal(m.sourceTick,c.tick-m.delay);
 const r=createWaterRegistry(),part=runOrchestration(r,waterPlan(waterDefaults,r),{stopTick:10});
 assert.deepEqual(branchOrchestration(r,part,10).checkpoints,j.checkpoints);
 assert.deepEqual(branchOrchestration(r,b,10).checkpoints,b.checkpoints);
 assert.throws(()=>branchOrchestration(r,j,10,{storage:{initial:0}}),/Immutable/);
 const corrupt=structuredClone(j);corrupt.checkpoints[10].states.storage.storage=999;
 assert.throws(()=>branchOrchestration(r,corrupt,10),/receipt mismatch/);
});
test("old thermal engine and general orchestrator reproduce each checkpoint",()=>{
 for(const params of [feedbackDefaults,{...feedbackDefaults,heatPerJob:0},{...feedbackDefaults,ventilation:.16}]){
  const old=simulateFeedback(params),j=runThermalOrchestration(params);
  assert.equal(j.plan.nodes.length,3);assert.equal(j.plan.links.length,6);
  assert.equal(j.checkpoints.length,old.checkpoints.length);
  for(let i=0;i<j.checkpoints.length;i++){
   assert.deepEqual(j.checkpoints[i].states.accounting,old.checkpoints[i].queue);
   assert.deepEqual(j.checkpoints[i].states.physics,old.checkpoints[i].thermal);
  }
 }
});
const n=(semantic,unit="x",type="number")=>({semantic,unit,type});
const engine=(id,cap,inputs,outputs)=>({id,version:"1",capabilities:[cap],inputs,outputs,init:()=>({}),step:()=>({state:{},outputs:Object.fromEntries(Object.keys(outputs).map(k=>[k,1]))})});
test("missing, ambiguous and incompatible ports, cycles and ambiguous engines fail closed",()=>{
 const r=new EngineRegistry().register(engine("a","source",{}, {x:n("flow")})).register(engine("b","sink",{x:n("flow")},{}));
 const spec={dt:1,steps:2,nodes:[{id:"a",capability:"source",config:{}},{id:"b",capability:"sink",config:{}}]};
 assert.equal(compose(r,spec).links.length,1);
 assert.throws(()=>compose(r,{...spec,nodes:[spec.nodes[1]]}),/found 0/);
 r.register(engine("c","other",{}, {x:n("flow")}));
 assert.throws(()=>compose(r,{...spec,nodes:[...spec.nodes,{id:"c",capability:"other",config:{}}]}),/found 2/);
 r.register(engine("d","different",{}, {x:n("flow","kg")}));
 assert.throws(()=>compose(r,{...spec,nodes:[{id:"d",capability:"different",config:{}},spec.nodes[1]],links:[{from:"d",out:"x",to:"b",in:"x",delay:0}]}),/Incompatible/);
 const cyc=new EngineRegistry().register(engine("a","first",{v:n("y")},{v:n("x")})).register(engine("b","second",{v:n("x")},{v:n("y")}));
 assert.throws(()=>compose(cyc,{...spec,nodes:[{id:"a",capability:"first",config:{}},{id:"b",capability:"second",config:{}}]}),/cycle/);
 r.register(engine("e","source",{}, {x:n("flow")}));
 assert.throws(()=>compose(r,spec),/found 2/);
});
test("invalid engine output does not mutate input checkpoint",()=>{
 const r=new EngineRegistry().register({...engine("a","source",{}, {x:n("flow")}),step(s){s.changed=true;return {state:s,outputs:{x:NaN}};}});
 const p=compose(r,{dt:1,steps:1,nodes:[{id:"a",capability:"source",config:{}}]});
 const c=initialize(r,p),old=structuredClone(c);
 assert.throws(()=>tick(r,p,c),/Invalid value/);assert.deepEqual(c,old);
});
test("different scenarios share the same supply and preserve mass balance",()=>{
 const j=runWater({...waterDefaults,conservation:0}),a=runWater(),b=branchWater(a,10,.8);
 for(const x of [j,a,b]){
  const s=x.checkpoints.at(-1).states.storage;
  assert.equal(s.storage+s.supplied,waterDefaults.initial+s.inflowTotal);
 }
 assert.equal(j.checkpoints.at(-1).states.storage.deficit,600);
 assert.equal(a.checkpoints.at(-1).states.storage.deficit,0);
 assert.equal(b.checkpoints.at(-1).states.storage.deficit,0);
});
