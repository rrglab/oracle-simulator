import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {providerConfig,proposeModel} from "../src/model-provider.mjs";
import {validateProposal,modelPrompt} from "../src/model-spec.mjs";
import {explore} from "../src/index.mjs";
const fixture=()=>{const problem=JSON.parse(readFileSync(new URL("../src/examples/resource-dynamics.json",import.meta.url)));return {status:"ready",notes:["Illustrative resource assumptions"],problem};};
test("proposal validation and executable result",()=>{const p=validateProposal(fixture());assert.ok(explore(p.problem,20).receiptHash);assert.ok(modelPrompt("What if?").includes("What if?"));assert.deepEqual(validateProposal({status:"needs-model",reason:"Insufficient data"}),{status:"needs-model",reason:"Insufficient data"});});
test("invalid references, unknown fields, oversized models rejected",()=>{for(const mutate of [p=>p.problem.initial.reserve=null,p=>p.problem.policies[0].rules.push({id:"bad",effects:[{metric:"missing",delta:2}]}),p=>p.problem.script="bad",p=>p.problem.horizon=100,p=>p.notes=[]]){const p=fixture();mutate(p);assert.throws(()=>validateProposal(p));}});
test("provider is explicit, credentials only sent to selected endpoint, no redirects",async()=>{
 assert.equal(providerConfig({}),null);
 assert.throws(()=>providerConfig({ORACLE_MODEL_BASE_URL:"http://external.invalid/v1",ORACLE_MODEL_ID:"x"}));
 const c=providerConfig({ORACLE_MODEL_BASE_URL:"http://127.0.0.1:12345/v1",ORACLE_MODEL_ID:"test",ORACLE_MODEL_API_KEY:"test-key"});
 let calls=0;const result=await proposeModel("What happens?",c,{fetcher:async(url,r)=>{calls++;assert.equal(url,"http://127.0.0.1:12345/v1/chat/completions");assert.equal(r.redirect,"error");assert.equal(r.headers.Authorization,"Bearer test-key");assert.equal(JSON.parse(r.body).messages[1].content,"What happens?");return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(fixture())}}]}));}});
 assert.equal(calls,1);assert.equal(result.status,"ready");assert.ok(!JSON.stringify(result).includes("test-key"));
 await assert.rejects(proposeModel("What happens?",c,{fetcher:async()=>new Response("bad",{status:429})}),/429/);
});
