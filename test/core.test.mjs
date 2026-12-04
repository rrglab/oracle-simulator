import {test} from "node:test";
import assert from "node:assert/strict";
import {defaults,runQueue,simulateQueue,journey,fork,interpret,validate} from "../src/core.mjs";
test("deterministic paired simulation",()=>assert.deepEqual(runQueue(defaults),runQueue(defaults)));
test("capacity reduces waiting with same arrivals and services",()=>{
 const [a,b,c]=runQueue(defaults);assert.ok(b.mean>a.mean);assert.ok(c.mean<b.mean);assert.equal(b.sample,c.sample);
 assert.ok(c.over<b.over);assert.ok(b.offeredLoad>=1-1e-12);
});
test("M/M/1 independent analytic check",()=>{
 const a=simulateQueue({arrival:8,service:5,servers:1,hours:10000,seed:55,target:15,warmup:1000});
 // Wq=rho/(mu-lambda), in minutes: 0.6667/(0.2-0.1333)=10.
 assert.ok(Math.abs(a.mean-10)<1,JSON.stringify({mean:a.mean}));
 assert.ok(Math.abs(a.utilization-2/3)<.03);
});
test("timeline physical bounds",()=>{
 const result=simulateQueue({...defaults,trace:true});
 assert.ok(result.timeline.every(t=>t.waiting>=0&&t.busy>=0&&t.busy<=defaults.servers));
});
test("branch preserves parent and reruns from checkpoint",()=>{
 const j=journey("What if demand rises?",defaults),old=structuredClone(j),b=fork(j,3,{extra:2});
 assert.deepEqual(j,old);assert.equal(b.parent.checkpoint,3);assert.equal(b.parameters.extra,2);
 assert.equal(b.events[2].state.nodes.length,2);assert.equal(b.events[4].state.nodes.length,6);
 assert.ok(b.events.at(-1).state.results[2].mean<j.events.at(-1).state.results[2].mean);
});
test("unsupported question and invalid parameters explicit",()=>{
 assert.equal(interpret("Why is the sky blue?").supported,false);
 assert.equal(interpret("What if demand increases by 25%?").parameters.increase,25);
 assert.throws(()=>validate({...defaults,arrival:0}));assert.throws(()=>validate({...defaults,servers:1.5}));
 assert.throws(()=>fork(journey("queue",defaults),99,{}));
});
test("unchanged demand and capacity produces identical metrics",()=>{
 const r=runQueue({...defaults,increase:0,extra:0});
 assert.deepEqual(r[0].timeline,r[2].timeline);assert.equal(r[0].mean,r[2].mean);
});
