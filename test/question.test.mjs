import {test} from "node:test";
import assert from "node:assert/strict";
import {compileQuestion,constructModel} from "../src/question.mjs";
import {runJourney} from "../src/simulation-core.mjs";
import {replay} from "../src/vendor/idea-factory/index.js";
import {defaults} from "../src/core.mjs";
const make=(q,patch={})=>constructModel(compileQuestion(q),patch);
const policies=(m,w=0)=>replay(m.input.problem,{world:w,mechanisms:[],events:[]}).policies;
const end=(p,k)=>p.outcome.final[k];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,JSON.stringify({a,b}));
test("queue compiler extracts values without labeling defaults as observations",()=>{
 const p=compileQuestion("What happens to waiting times with 2 service points if demand increases by 25% and we add 1 service point?");
 assert.equal(p.kind,"queue");
 const m=constructModel(p);
 assert.equal(m.input.servers,2);assert.equal(m.input.increase,25);assert.equal(m.input.extra,1);
 assert.equal(p.fields.find(x=>x.id==="arrival").source,"illustrative assumption");
 assert.equal(p.fields.find(x=>x.id==="increase").source,"extracted from question");
 assert.equal(make("Hvordan endres ventetid hvis etterspørselen øker med 30%?").input.increase,30);
 assert.throws(()=>constructModel(p,{servers:1.5}));
 assert.throws(()=>constructModel(p,{imaginary:1}));
});
test("thermal generated model equals independent geometric cooling reference",()=>{
 const p=compileQuestion("How quickly does a cup cool from 80°C to 30°C at ambient 20°C?");
 assert.equal(p.kind,"thermal");
 const m=constructModel(p),r=policies(m);
 near(end(r[0],"temperature"),20+60*Math.pow(.85,20));
 near(end(r[1],"temperature"),20+60*Math.pow(.775,20));
 const targetStep=r[0].history.findIndex(s=>s.temperature<=30)+1;
 assert.equal(targetStep,Math.ceil(Math.log(10/60)/Math.log(.85)));
 for(const w of [0,1])for(const p of policies(m,w))assert.ok(p.history.every(s=>s.temperature>=20&&s.temperature<=80));
 const cold=make("How quickly does temperature rise from -20°C to 0°C at ambient 20°C?");
 assert.equal(cold.input.problem.initial.temperature,-20);
});
test("water model mass balance and first deficit agree with arithmetic",()=>{
 const p=compileQuestion("What if a reservoir starts with 1000 liters and its inflow decreases by 50% over 20 days?");
 assert.equal(p.fields.find(x=>x.id==="reduction").value,50);
 assert.equal(p.fields.find(x=>x.id==="reduction").source,"extracted from question");
 const m=constructModel(p),normal=policies(m),dry=policies(m,1);
 near(end(normal[0],"reserve"),1000+20*(80-100));
 near(end(dry[0],"reserve"),1000+20*(40-100));
 near(end(dry[1],"reserve"),1000+20*(40-80));
 assert.equal(dry[0].history.findIndex(s=>s.reserve<0)+1,17);
});
test("adoption model conserves population for all worlds and policies",()=>{
 const m=make("How does adoption spread through 1000 people over 20 days?");
 for(const w of [0,1])for(const p of policies(m,w))for(const s of p.history){
  near(s.adopters+s.nonadopters,1000);assert.ok(s.adopters>=0&&s.nonadopters>=0);
 }
 near(end(policies(m)[0],"adopters"),1000-980*Math.pow(.92,20));
 assert.throws(()=>make("How does adoption spread?",{population:10,initial:20}));
});
test("all local question families actually run through registered engines",()=>{
 for(const q of ["What if waiting time increases?","How quickly does cooling occur?","What if a reservoir dries up?","How does adoption change?"]){
  const m=make(q),j=runJourney(q,m.engine,m.input);assert.ok(j.events.at(-1).state.results);
 }
});
test("unknown and ambiguous questions abstain rather than invent relevance",()=>{
 for(const q of ["Why is the sky blue?","What happens to temperature and waiting times?","What is the capital of Norway?","Should I wait before investing?"])assert.equal(compileQuestion(q).status,"needs-model");
 assert.throws(()=>compileQuestion(""));
});
