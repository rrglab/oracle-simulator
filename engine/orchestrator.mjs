import {sha256} from "./browser-hash.mjs";
const copy=x=>structuredClone(x);
const own=(o,k)=>Object.hasOwn(o,k);
const id=x=>typeof x==="string"&&/^[a-z][a-zA-Z0-9_-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x);
const types={
 number:x=>typeof x==="number"&&Number.isFinite(x),
 count:x=>Number.isSafeInteger(x)&&x>=0,
 ids:x=>Array.isArray(x)&&x.every(Number.isSafeInteger)&&new Set(x).size===x.length,
 boolean:x=>typeof x==="boolean",
 record:x=>{try{return !!x&&typeof x==="object"&&!Array.isArray(x)&&!!canonical(x);}catch{return false;}}
};
function checkValue(p,v){if(!types[p.type]?.(v))throw Error("Invalid value for "+p.semantic+" ("+p.type+")");return copy(v);}
function validPort(p){return p&&id(p.semantic)&&typeof p.unit==="string"&&p.unit.length>0&&own(types,p.type);}
const compatible=(a,b)=>a.semantic===b.semantic&&a.unit===b.unit&&a.type===b.type;
function canonical(x){
 if(x===null||typeof x==="string"||typeof x==="boolean"||typeof x==="number"&&Number.isFinite(x))return x;
 if(Array.isArray(x))return x.map(canonical);
 if(x&&typeof x==="object"&&Object.getPrototypeOf(x)===Object.prototype)return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
 throw Error("State must be finite JSON data");
}
export class EngineRegistry{
 #engines=new Map();
 register(engine){
  if(!id(engine?.id)||typeof engine.version!=="string"||!engine.version||!Array.isArray(engine.capabilities)||!engine.capabilities.every(id)||typeof engine.step!=="function"||typeof engine.init!=="function"||this.#engines.has(engine.id))throw Error("Invalid or duplicate engine");
  for(const group of [engine.inputs,engine.outputs]){
   if(!group||Object.entries(group).some(([k,v])=>!id(k)||!validPort(v)))throw Error("Invalid engine port");
  }
  this.#engines.set(engine.id,{...engine,capabilities:[...engine.capabilities],inputs:copy(engine.inputs),outputs:copy(engine.outputs)});return this;
 }
 get(key){const e=this.#engines.get(key);if(!e)throw Error("Unknown engine "+key);return e;}
 list(){return [...this.#engines.values()].map(({id,version,capabilities,inputs,outputs})=>copy({id,version,capabilities,inputs,outputs}));}
}
export function compose(registry,spec){
 if(!spec||!Array.isArray(spec.nodes)||!spec.nodes.length||spec.nodes.length>16||!Number.isFinite(spec.dt)||spec.dt<=0||!Number.isInteger(spec.steps)||spec.steps<1||spec.steps>2000)throw Error("Invalid composition spec");
 const nodes=spec.nodes.map(n=>{
  if(!id(n.id)||!id(n.capability)||!n.config||typeof n.config!=="object")throw Error("Invalid node");
  const choices=registry.list().filter(e=>e.capabilities.includes(n.capability)&&(!n.engine||e.id===n.engine));
  if(choices.length!==1)throw Error("Expected one engine for "+n.id+"; found "+choices.length);
  const e=registry.get(choices[0].id);e.validate?.(copy(n.config));
  return {id:n.id,engine:e.id,version:e.version,capability:n.capability,config:canonical(n.config)};
 });
 if(new Set(nodes.map(n=>n.id)).size!==nodes.length)throw Error("Duplicate node");
 const byId=Object.fromEntries(nodes.map(n=>[n.id,n]));
 const getPort=(node,group,key)=>{
  if(!own(byId,node)||!id(key))throw Error("Unknown node or port");
  const e=registry.get(byId[node].engine);
  if(!own(e[group],key))throw Error("Unknown port "+node+"."+key);return e[group][key];
 };
 const explicit=spec.links??[];
 if(!Array.isArray(explicit)||explicit.length>128)throw Error("Invalid links");
 const links=[],bound=new Set();
 function add(l){
  const a=getPort(l.from,"outputs",l.out),b=getPort(l.to,"inputs",l.in);
  if(!compatible(a,b))throw Error("Incompatible semantic/type/unit: "+l.from+"."+l.out+" -> "+l.to+"."+l.in);
  if(l.delay!==0&&l.delay!==1)throw Error("Delay must be zero or one tick");
  const key=l.to+"."+l.in;if(bound.has(key))throw Error("Multiple drivers for "+key);
  const edge={from:l.from,out:l.out,to:l.to,in:l.in,delay:l.delay};
  if(l.delay===1)edge.initial=checkValue(b,l.initial);
  else if(own(l,"initial"))throw Error("Initial value only for delayed link");
  links.push(edge);bound.add(key);
 }
 explicit.forEach(add);
 for(const n of nodes){
  const e=registry.get(n.engine);
  for(const [name,p] of Object.entries(e.inputs)){
   if(bound.has(n.id+"."+name))continue;
   const candidates=[];
   for(const src of nodes)if(src.id!==n.id)for(const [out,v] of Object.entries(registry.get(src.engine).outputs))if(compatible(v,p))candidates.push({from:src.id,out,to:n.id,in:name,delay:0});
   if(candidates.length!==1)throw Error("Expected one source for "+n.id+"."+name+"; found "+candidates.length);
   add(candidates[0]);
  }
 }
 const pending=new Set(nodes.map(n=>n.id)),order=[];
 while(pending.size){
  const next=[...pending].filter(n=>!links.some(l=>l.delay===0&&l.to===n&&pending.has(l.from))).sort();
  if(!next.length)throw Error("Instantaneous cycle; declare a one-tick delay explicitly");
  for(const n of next){pending.delete(n);order.push(n);}
 }
 return {schemaVersion:"oracle.orchestration.v1",dt:spec.dt,steps:spec.steps,nodes,links,order};
}
function descriptors(registry,plan){
 return Object.fromEntries(plan.nodes.map(n=>{
  const e=registry.get(n.engine);if(e.version!==n.version)throw Error("Engine version mismatch: "+n.id);return [n.id,e];
 }));
}
export function initialize(registry,plan){
 const engines=descriptors(registry,plan),states={};
 for(const n of plan.nodes)states[n.id]=canonical(engines[n.id].init(copy(n.config)));
 return {tick:0,time:0,states,outputs:{},messages:[]};
}
export function tick(registry,plan,checkpoint){
 if(checkpoint.tick>=plan.steps)throw Error("Horizon reached");
 const engines=descriptors(registry,plan),states={},outputs={},messages=[];
 for(const key of plan.order){
  const n=plan.nodes.find(x=>x.id===key),e=engines[key],inputs={};
  for(const l of plan.links.filter(x=>x.to===key)){
   const value=l.delay===0?outputs[l.from]?.[l.out]:checkpoint.tick===0?l.initial:checkpoint.outputs[l.from]?.[l.out];
   inputs[l.in]=checkValue(e.inputs[l.in],value);
   messages.push({...l,value:copy(inputs[l.in]),sourceTick:l.delay?checkpoint.tick:checkpoint.tick+1});
  }
  const result=e.step(copy(checkpoint.states[key]),inputs,copy(n.config),{tick:checkpoint.tick,time:checkpoint.time,dt:plan.dt});
  if(!result||!result.outputs||Object.keys(result.outputs).length!==Object.keys(e.outputs).length)throw Error("Invalid engine result: "+key);
  states[key]=canonical(result.state);outputs[key]={};
  for(const [k,p] of Object.entries(e.outputs))outputs[key][k]=checkValue(p,result.outputs[k]);
 }
 return {tick:checkpoint.tick+1,time:(checkpoint.tick+1)*plan.dt,states,outputs,messages};
}
function finish(plan,checkpoints,interventions,parent){
 const payload=canonical({plan,checkpoints,interventions,parent});
 return {schemaVersion:"oracle.orchestrated-journey.v1",status:checkpoints.at(-1).tick===plan.steps?"completed":"paused",...payload,receipt:sha256(JSON.stringify(payload))};
}
export function runOrchestration(registry,plan,{stopTick=plan.steps}={}){
 if(!Number.isInteger(stopTick)||stopTick<0||stopTick>plan.steps)throw Error("Invalid stop tick");
 const checkpoints=[initialize(registry,plan)];
 for(let i=0;i<stopTick;i++)checkpoints.push(tick(registry,plan,checkpoints.at(-1)));
 return finish(plan,checkpoints,[],null);
}
export function branchOrchestration(registry,parent,at,patch={}){
 if(parent?.schemaVersion!=="oracle.orchestrated-journey.v1"||!Number.isInteger(at)||at<0||at>=parent.checkpoints.length)throw Error("Invalid branch checkpoint");
 if(!patch||typeof patch!=="object"||Array.isArray(patch))throw Error("Invalid intervention patch");
 const {plan:root,checkpoints:history,interventions:old}=parent;
 if(parent.receipt!==sha256(JSON.stringify(canonical({plan:root,checkpoints:history,interventions:old,parent:parent.parent}))))throw Error("Checkpoint receipt mismatch");
 const earlier=old.filter(x=>x.tick<at),same=old.find(x=>x.tick===at)?.patch??{};
 const merged=copy(same);
 for(const [key,values] of Object.entries(patch)){
  const n=root.nodes.find(x=>x.id===key);if(!n||!values||typeof values!=="object"||Array.isArray(values))throw Error("Invalid intervention node");
  const e=registry.get(n.engine);
  if(Object.keys(values).some(k=>!(e.mutable??[]).includes(k)))throw Error("Immutable configuration");
  merged[key]={...merged[key],...canonical(values)};
 }
 const plan=copy(root);
 for(const change of [...earlier,{tick:at,patch:merged}])for(const [key,values] of Object.entries(change.patch)){
  const n=plan.nodes.find(x=>x.id===key);Object.assign(n.config,values);
  registry.get(n.engine).validate?.(copy(n.config));
 }
 const checkpoints=history.slice(0,at+1).map(copy);
 for(let i=at;i<plan.steps;i++)checkpoints.push(tick(registry,plan,checkpoints.at(-1)));
 return finish(root,checkpoints,[...earlier,{tick:at,patch:merged}],{receipt:parent.receipt,tick:at});
}

// A topology change starts a new segment at an existing checkpoint. Existing
// state is retained only for identical engine/version/config contracts.
export function migrateCheckpoint(registry,oldPlan,newPlan,checkpoint,{reset=[],carryOutputs=[]}={}){
 if(oldPlan.dt!==newPlan.dt||oldPlan.steps!==newPlan.steps||!Number.isInteger(checkpoint.tick)||checkpoint.tick<0||checkpoint.tick>=newPlan.steps)throw Error("Incompatible migration clock");
 if(!Array.isArray(reset)||new Set(reset).size!==reset.length||reset.some(k=>!newPlan.nodes.some(n=>n.id===k)))throw Error("Invalid migration reset");
 if(!Array.isArray(carryOutputs)||carryOutputs.some(k=>!reset.includes(k)))throw Error("Invalid output migration");
 const states={},outputs={};
 for(const n of newPlan.nodes){
  const e=registry.get(n.engine);if(e.version!==n.version)throw Error("Engine version mismatch");
  const old=oldPlan.nodes.find(x=>x.id===n.id);
  const unchanged=old&&old.engine===n.engine&&old.version===n.version&&JSON.stringify(canonical(old.config))===JSON.stringify(canonical(n.config));
  if(unchanged&&!reset.includes(n.id)){
   if(!own(checkpoint.states,n.id))throw Error("Missing existing state");
   states[n.id]=canonical(checkpoint.states[n.id]);
   if(own(checkpoint.outputs,n.id))outputs[n.id]=canonical(checkpoint.outputs[n.id]);
  }else{
   if(old&&!reset.includes(n.id))throw Error("Changed engine requires explicit reset: "+n.id);
   states[n.id]=canonical(e.init(copy(n.config)));
   if(carryOutputs.includes(n.id)){
    if(!old||!own(checkpoint.outputs,n.id))throw Error("Missing carried output");
    const prior=registry.get(old.engine);
    if(Object.keys(prior.outputs).length!==Object.keys(e.outputs).length||Object.entries(e.outputs).some(([k,v])=>!own(prior.outputs,k)||!compatible(v,prior.outputs[k])))throw Error("Incompatible carried output contract");
    outputs[n.id]=Object.fromEntries(Object.entries(e.outputs).map(([k,v])=>[k,checkValue(v,checkpoint.outputs[n.id][k])]));
   }
  }
 }
 // An unchanged delayed receiver must have a real previous output. At tick 0
 // normal initial link values apply; at later ticks no implicit history exists.
 if(checkpoint.tick>0)for(const l of newPlan.links.filter(x=>x.delay===1)){
  if(!own(outputs,l.from)||!own(outputs[l.from],l.out))throw Error("New delayed source has no history: "+l.from);
  const receiver=registry.get(newPlan.nodes.find(n=>n.id===l.to).engine);
  checkValue(receiver.inputs[l.in],outputs[l.from][l.out]);
 }
 return {tick:checkpoint.tick,time:checkpoint.time,states,outputs,messages:[]};
}
export function continueSegment(registry,plan,checkpoint){
 const checkpoints=[copy(checkpoint)];
 for(let i=checkpoint.tick;i<plan.steps;i++)checkpoints.push(tick(registry,plan,checkpoints.at(-1)));
 return checkpoints;
}
