import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {sha256} from "../src/browser-hash.mjs";
import {registry,selectEngine,runJourney,branchJourney,expandFromDiscovery,replayOutcome,syntheticObservations} from "../src/simulation-core.mjs";
import {explore,replay} from "../src/vendor/idea-factory/index.js";
import {discover} from "../src/vendor/idea-factory/discovery.js";
import {defaults} from "../src/core.mjs";
const sample=(name="resource")=>JSON.parse(readFileSync("src/examples/"+name+"-dynamics.json","utf8"));
test("registry dispatches three engines with explicit input precedence",()=>{
 assert.equal(registry.size,3);
 assert.equal(selectEngine("What happens to waiting?").engine,"queue.discrete-event.v1");
 assert.equal(selectEngine("Why wait?","exploration.v1").engine,"world.explore.v1");
 assert.equal(selectEngine("Why?","mechanism-discovery.v1").engine,"world.discover.v1");
 assert.equal(selectEngine("Why is the sky blue?").supported,false);
 assert.throws(()=>selectEngine("What?","invalid"));
 assert.equal(runJourney("Waiting time","queue.discrete-event.v1",defaults).events.length,8);
});
test("browser hash matches Node for Unicode, padding boundaries and large input",()=>{
 for(const s of ["","abc","åäö 🌍","x".repeat(55),"x".repeat(56),"x".repeat(64),"x".repeat(100000),JSON.stringify(sample())])
  assert.equal(sha256(s),createHash("sha256").update(s).digest("hex"));
});
test("Oracle receipts equal unmodified upstream outputs",()=>{
 for(const name of ["resource","market"]){
  const p=sample(name),j=runJourney("What if?", "world.explore.v1",{problem:p,budget:200});
  assert.deepEqual(j.events.at(-1).state.results,explore(p,200));
  assert.deepEqual(replayOutcome(j).policies,replay(p,explore(p,200).adaptive.best.candidate).policies);
  assert.equal(j.events[2].state.nodes.length,Object.keys(p.initial).length);
  assert.ok(j.events[4].state.nodes.length>j.events[2].state.nodes.length);
 }
});
test("discovery -> expanded model -> new search, preserving parent",()=>{
 const o=syntheticObservations(sample()),j=runJourney("Why does the model diverge?","world.discover.v1",{observations:o});
 const r=j.events.at(-1).state.results;
 assert.deepEqual(r,discover(o));assert.equal(r.status,"holdout-supported-hypothesis");
 const copy=structuredClone(j),next=expandFromDiscovery(j,50);
 assert.deepEqual(j,copy);assert.equal(next.input.problem.mechanisms.length,1);
 assert.deepEqual(next.input.problem.mechanisms[0],r.mechanism);
 assert.equal(next.parent.receipt,r.receiptHash);
 assert.equal(next.events.at(-1).state.results.hypotheses[0].status,"untested");
});
test("branch/replay checkpoint preservation and invalid inputs",()=>{
 const p=sample(),j=runJourney("What if?","world.explore.v1",{problem:p,budget:30});
 const b=branchJourney(j,3,{problem:{...p,seed:43},budget:30});
 assert.equal(j.input.problem.seed,42);assert.equal(b.input.problem.seed,43);assert.equal(b.parent.checkpoint,3);
 assert.throws(()=>branchJourney(j,100,b.input));assert.throws(()=>runJourney("x","world.explore.v1",{problem:p,budget:0}));
 assert.throws(()=>runJourney("x","unknown",{}));
});
test("adopted sources match pinned source hashes",()=>{
 for(const [name,sha] of [["index.js","2e2c40f2a42f861141472e43d61add72cf29a897795ceb84c5c904c14280e7a2"],["discovery.js","779d85be96134746f361d9164bc355545820ed49a96ac4c0f09a03d8fe262adb"]])
  assert.equal(createHash("sha256").update(readFileSync("src/vendor/idea-factory/"+name)).digest("hex"),sha);
});
