import {test} from "node:test";
import assert from "node:assert/strict";
import {simulateQuestion} from "../src/index.mjs";
test("public API dispatches validated local simulations and abstains",async()=>{
 for(const q of ["What if waiting time increases?","How quickly does cooling occur?","What if a reservoir dries up?","How does adoption spread?","What if a reservoir uses feedback and conservation?"]){
  const r=await simulateQuestion(q);assert.equal(r.plan.status,"ready");assert.ok(r.result);
 }
 const unsupported=await simulateQuestion("Why is the sky blue?");
 assert.equal(unsupported.plan.status,"needs-model");assert.equal(unsupported.result,null);
});
test("public API rejects invalid assumptions",async()=>{
 await assert.rejects(simulateQuestion("What if waiting time increases?",{servers:-1}));
});
