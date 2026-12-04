import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execute} from "../dist/worker.mjs";
import {simulateQuestion,explore,discover} from "../src/index.mjs";
import {syntheticObservations} from "../src/simulation-core.mjs";
for(const q of ["What if waiting time increases?","How quickly does cooling occur?","What if a reservoir dries up?","How does adoption spread?","What if a reservoir uses feedback and conservation?","What happens to waiting times with a cooling process and ventilation feedback?"]){
 const a=execute({mode:"question",question:q}),b=await simulateQuestion(q);
 assert.deepEqual(a.result,b.result);
}
const problem=JSON.parse(readFileSync(new URL("../src/examples/resource-dynamics.json",import.meta.url),"utf8"));
assert.deepEqual(execute({mode:"explore",problem,budget:30}).result,explore(problem,30));
const obs=syntheticObservations(problem);
assert.deepEqual(execute({mode:"discover",observations:obs}).result,discover(obs));
assert.throws(()=>execute({mode:"explore",problem,budget:0}));
assert.equal(execute({mode:"question",question:"Why is the sky blue?"}).result,null);
console.log("Browser/Node parity: 6 templates, exploration, discovery, invalid input and abstention verified.");
