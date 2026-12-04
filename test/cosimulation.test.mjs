import {test} from "node:test";
import assert from "node:assert/strict";
import {feedbackDefaults as d,simulateFeedback,branchFeedback,compareFeedback,thermalStep,validateFeedback,advanceTick,queueParticipant,thermalParticipant} from "../src/cosimulation.mjs";
import {compileQuestion,constructModel} from "../src/question.mjs";
test("thermal evolution matches independent limits and semigroup",()=>{
 const p={...d,heatPerJob:0};
 const x=thermalStep(20,80,p,2,10);
 assert.ok(Math.abs(x.temperature-(20+60*Math.exp(-1.5)))<1e-10);
 assert.equal(x.room,20);
 for(const v of [.08,.15]){
  const p={...d,ventilation:v};
  const a=thermalStep(22,80,p,2,.5),b=thermalStep(a.room,a.temperature,p,2,.5),c=thermalStep(22,80,p,2,1);
  assert.ok(Math.abs(b.room-c.room)<1e-10);assert.ok(Math.abs(b.temperature-c.temperature)<1e-10);
 }
});
test("paired experiments exhibit both directions of coupling and preserve jobs",()=>{
 const [zero,active,vent]=compareFeedback(d).map(x=>x.journey);
 assert.deepEqual(zero.arrivals,active.arrivals);assert.deepEqual(active.arrivals,vent.arrivals);
 assert.ok(active.metrics.peakRoom>zero.metrics.peakRoom);assert.ok(active.metrics.completed<zero.metrics.completed);
 assert.ok(vent.metrics.completed>active.metrics.completed);
 for(const j of [zero,active,vent])for(const c of j.checkpoints){
  const q=c.queue;assert.equal(q.cursor,q.waiting.length+q.active.length+q.completed);
  assert.equal(q.started,q.active.length+q.completed);assert.deepEqual(q.active.map(x=>x.id),c.thermal.jobs.map(x=>x.id));
  assert.ok(c.thermal.room>=d.ambient-1e-9);
  if(c.exchange){assert.equal(c.exchange.roomTemperature,c.thermal.room);assert.deepEqual(c.exchange.completed,q.lastCompleted);}
 }
});
test("exact branch preserves prefix, future arrivals and unchanged continuation",()=>{
 const j=simulateFeedback(d),at=240,b=branchFeedback(j,at,{}),v=branchFeedback(j,at,{ventilation:.16});
 assert.deepEqual(b.checkpoints,j.checkpoints);assert.deepEqual(v.checkpoints.slice(0,at+1),j.checkpoints.slice(0,at+1));
 assert.deepEqual(v.arrivals,j.arrivals);assert.equal(v.parent.receipt,j.receipt);assert.ok(v.metrics.completed>j.metrics.completed);
 assert.equal(j.interventions.length,0);
 const b2=branchFeedback(v,300,{});assert.deepEqual(b2.checkpoints,v.checkpoints);
 const same=branchFeedback(v,at,{});assert.deepEqual(same.checkpoints,v.checkpoints);
 const before=branchFeedback(v,100,{});assert.deepEqual(before.checkpoints,j.checkpoints);
});
test("real stop/resume from a partial checkpoint matches uninterrupted state",()=>{
 const part=simulateFeedback(d,{stopTick:100}),full=simulateFeedback(d),resume=branchFeedback(part,100,{});
 assert.equal(part.status,"paused");assert.equal(resume.status,"completed");assert.deepEqual(resume.checkpoints,full.checkpoints);
});
test("step refinement bounds quantization error with no feedback",()=>{
 const a=simulateFeedback({...d,heatPerJob:0,dt:1}),b=simulateFeedback({...d,heatPerJob:0,dt:.25});
 const analytic=Math.log(6)/d.rate;
 assert.ok(a.metrics.meanServiceCompleted>=analytic&&a.metrics.meanServiceCompleted<analytic+1+1e-9);
 assert.ok(b.metrics.meanServiceCompleted>=analytic&&b.metrics.meanServiceCompleted<analytic+.25+1e-9);
});
test("typed interface rejects bad messages and invalid interventions",()=>{
 const j=simulateFeedback(d,{stopTick:2});
 assert.throws(()=>advanceTick(j.checkpoints[0],d,j.arrivals,{queue:queueParticipant,thermal:{...thermalParticipant,advance:()=>({state:{room:20,jobs:[]},outputs:{completed:[999],roomTemperature:20},samples:[]})}}),/unknown job/);
 assert.throws(()=>branchFeedback(j,1,{seed:7}),/Only future/);
 assert.throws(()=>validateFeedback({...d,dt:.3}),/step/);
 assert.throws(()=>validateFeedback({...d,target:10}),/Cooling/);
});
test("question compiler routes explicit feedback and deterministically replays",()=>{
 const plan=compileQuestion("What happens to waiting times if a cooling process creates room heat feedback from 80°C to 30°C at ambient 20°C?");
 assert.equal(plan.kind,"feedback");const m=constructModel(plan);
 assert.equal(m.engine,"cosimulation.thermal-queue.v1");
 const j=simulateFeedback(m.input),r=simulateFeedback(m.input);
 assert.equal(j.receipt,r.receipt);
});
