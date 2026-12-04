import {test} from "node:test";
import assert from "node:assert/strict";
import {runComposition,solveThermal,validateThermal,compositionDefaults} from "../src/composition.mjs";
import {runQueue} from "../src/core.mjs";
const p=compositionDefaults.thermal;
test("external SciPy adapter matches independent analytic solution",async()=>{
 const r=await solveThermal(p);
 assert.equal(r.engine,"scipy.solve_ivp.RK45");
 assert.ok(Math.abs(r.durationMinutes-Math.log((p.initial-p.ambient)/(p.target-p.ambient))/p.rate)<1e-6);
 assert.equal(r.trajectory.length,41);
 assert.ok(Math.abs(r.trajectory.at(-1).temperature-p.target)<1e-7);
 for(const x of r.trajectory)assert.ok(Math.abs(x.temperature-(p.ambient+(p.initial-p.ambient)*Math.exp(-p.rate*x.minute)))<1e-6);
});
test("actual coupled experiment uses solver duration and preserves event provenance",async()=>{
 const j=await runComposition("Cooling capacity and waiting",compositionDefaults);
 assert.equal(j.status,"completed");
 const s=j.events.at(-1).state;
 assert.equal(s.edges[0].value,s.thermal.durationMinutes);
 assert.deepEqual(s.queue,runQueue({...compositionDefaults.queue,service:s.thermal.durationMinutes}));
 assert.equal(j.events.find(e=>e.type==="coupling").state.queue,null);
 assert.ok(s.queue[1].mean>s.queue[0].mean);
 assert.ok(s.queue[2].mean<s.queue[1].mean);
});
test("unreachable within horizon does not fabricate service duration",async()=>{
 const j=await runComposition("Cooling capacity",{...compositionDefaults,thermal:{...p,horizon:1}});
 assert.equal(j.status,"target-not-reached");
 assert.equal(j.events.at(-1).state.queue,null);
});
test("heating branch works and invalid physical targets are rejected",async()=>{
 const h=await solveThermal({...p,initial:20,ambient:80,target:70});
 assert.ok(Math.abs(h.durationMinutes-Math.log(6)/.15)<1e-6);
 assert.throws(()=>validateThermal({...p,target:10}));
 assert.throws(()=>validateThermal({...p,script:"not allowed"}));
});
test("unsupported service duration halts composition",async()=>{
 const j=await runComposition("Slow process",{...compositionDefaults,thermal:{...p,rate:.01,horizon:300}});
 assert.equal(j.status,"duration-out-of-range");
 assert.equal(j.events.at(-1).state.queue,null);
});
test("failed external runtime is explicit",async()=>{
 await assert.rejects(solveThermal(p,{python:"oracle-no-such-runtime"}),/runtime unavailable|input failed/);
});
import {compileQuestion,constructModel} from "../src/question.mjs";
test("combined question selects both engines without manual JSON",async()=>{
 const q="What happens to waiting times with 2 service points if a cooling process determines service capacity from 80°C to 30°C at ambient 20°C?";
 const plan=compileQuestion(q);
 assert.equal(plan.kind,"composition");
 const m=constructModel(plan,{"queue.arrival":4});
 assert.equal(m.input.thermal.target,30);
 assert.equal(m.input.queue.servers,2);
 assert.equal(m.input.queue.arrival,4);
 const j=await runComposition(q,m.input);
 assert.equal(j.status,"completed");
});
