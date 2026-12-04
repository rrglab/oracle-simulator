import {createTransitionModel} from "./vendor/idea-factory/index.js";
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x,keys)=>{if(!plain(x)||Object.keys(x).some(k=>!keys.includes(k)))throw Error("Unexpected model field");};
const label=x=>typeof x==="string"&&x.trim().length>0&&x.length<=1000;
export const MODEL_SYSTEM_PROMPT=`Translate a question into a bounded hypothetical dynamic simulation, not a forecast. Output only JSON, no Markdown. If unsupported, return {"status":"needs-model","reason":"..."}. Otherwise return {"status":"ready","notes":["Explicit assumptions, units, uncertainties, and what would require measurement"],"problem":{"schemaVersion":"exploration.v1","title":"...","seed":42,"horizon":20,"objective":"both","initial":{"stock":100,"flow":5},"weights":{"stock":1},"worlds":[{"id":"baseline","assumptions":["Hypothetical values"],"rules":[{"id":"use","effects":[{"metric":"stock","delta":0,"source":"flow","scale":-1}]}]}],"mechanisms":[],"policies":[{"id":"unchanged","rules":[]},{"id":"reduce-use","rules":[{"id":"save","effects":[{"metric":"stock","delta":1}]}]}],"shocks":[],"maxShocks":0,"descriptors":[{"metric":"stock","width":10}]}}.
Each time step: apply optional shock, then calculate all active rule effects from the same state snapshot and sum the deltas. effect is metric, delta, optionally source and scale (delta + state[source]*scale). Optional rule.when is array of metric, op (lt,lte,gt,gte), value. Mechanisms have id,hypothesis,nextTest,rules; shocks have id,assumption,effects. Include two or more meaningful policies; all metrics must exist in initial. Limits: horizon 1–60; 1–16 metrics; 1–4 worlds, 2–4 policies, 0–4 mechanisms, 0–8 shocks; <=8 rules per set, <=8 effects and <=4 conditions per rule. No code, tools, URLs, fabricated observations or external actions. All unprovided values are illustrative assumptions. Abstain if this grammar cannot represent the question responsibly.`;
export function modelPrompt(question){
 if(typeof question!=="string"||!question.trim()||question.length>1000)throw Error("Question must be 1–1000 characters");
 return MODEL_SYSTEM_PROMPT+"\n\nQuestion: "+question.trim();
}
export function validateProposal(raw){
 if(typeof raw==="string"){
  if(raw.length>64000)throw Error("Model response exceeds 64 KB");
  raw=JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,""));
 }
 if(raw?.status==="needs-model"){
  exact(raw,["status","reason"]);if(!label(raw.reason))throw Error("Abstention requires a reason");return structuredClone(raw);
 }
 exact(raw,["status","notes","problem"]);
 if(raw.status!=="ready"||!Array.isArray(raw.notes)||!raw.notes.length||raw.notes.length>20||!raw.notes.every(label))throw Error("Explicit assumptions required");
 const p=raw.problem;
 exact(p,["schemaVersion","title","seed","horizon","objective","initial","weights","worlds","mechanisms","policies","shocks","maxShocks","descriptors"]);
 if(!label(p.title)||p.horizon>60||Object.keys(p.initial??{}).length>16)throw Error("Model exceeds bounds");
 const arr=(a,n)=>{if(!Array.isArray(a)||a.length>n)throw Error("Model exceeds bounds");return a;};
 const effects=a=>arr(a,8).forEach(e=>exact(e,["metric","delta","source","scale"]));
 const rules=a=>arr(a,8).forEach(r=>{exact(r,["id","effects","when"]);effects(r.effects);if(r.when!==undefined)arr(r.when,4).forEach(c=>exact(c,["metric","op","value"]));});
 arr(p.worlds,4).forEach(w=>{exact(w,["id","assumptions","rules"]);rules(w.rules);});
 arr(p.policies,4).forEach(q=>{exact(q,["id","rules"]);rules(q.rules);});
 arr(p.mechanisms,4).forEach(m=>{exact(m,["id","hypothesis","nextTest","rules"]);rules(m.rules);});
 arr(p.shocks,8).forEach(s=>{exact(s,["id","assumption","effects"]);effects(s.effects);});
 arr(p.descriptors,3).forEach(d=>exact(d,["metric","width"]));
 if(JSON.stringify(raw).length>64000)throw Error("Model exceeds 64 KB");
 createTransitionModel(p);
 return structuredClone(raw);
}
