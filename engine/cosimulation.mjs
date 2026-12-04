import {sha256} from "./browser-hash.mjs";
export const feedbackDefaults=Object.freeze({initial:80,ambient:20,target:30,rate:.15,ventilation:.08,heatPerJob:.45,arrival:4,servers:2,horizon:240,dt:.5,seed:42});
const bounds={initial:[-100,250],ambient:[-100,250],target:[-100,250],rate:[.001,2],ventilation:[.005,2],heatPerJob:[0,5],arrival:[.1,30],servers:[1,8],horizon:[10,480],dt:[.25,2],seed:[0,4294967295]};
const copy=x=>structuredClone(x);
export function validateFeedback(p){
 if(!p||Object.keys(p).length!==Object.keys(bounds).length||Object.keys(p).some(k=>!Object.hasOwn(bounds,k)))throw Error("Invalid co-simulation parameters");
 for(const [k,[lo,hi]] of Object.entries(bounds))if(typeof p[k]!=="number"||!Number.isFinite(p[k])||p[k]<lo||p[k]>hi)throw Error("Invalid "+k);
 for(const k of ["servers","horizon","seed"])if(!Number.isInteger(p[k]))throw Error(k+" must be integer");
 if(![.25,.5,1,2].includes(p.dt)||!Number.isInteger(p.horizon/p.dt))throw Error("Choose .25, .5, 1 or 2 minute step dividing horizon");
 if(!(p.initial>p.target&&p.target>p.ambient))throw Error("Cooling requires initial > target > ambient");
 if(p.ambient+p.heatPerJob*p.servers/p.ventilation>250)throw Error("Room equilibrium exceeds validated thermal range");
 return copy(p);
}
function seeded(seed){return ()=>{let t=seed=(seed+0x6D2B79F5)>>>0;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return (((t^(t>>>14))>>>0)+.5)/4294967296;};}
export function makeArrivals(p){
 const rng=seeded(p.seed),out=[];let minute=0;
 while(true){minute+=-Math.log(rng())*60/p.arrival;if(minute>p.horizon)break;if(out.length>=1000)throw Error("Arrival limit exceeded");out.push({id:out.length+1,minute});}
 return out;
}
// Explicit staged scheduler: engine outputs flow through typed ports. A tick is
// atomic: input states are never mutated, and commit occurs only after all stages.
const finite=v=>typeof v==="number"&&Number.isFinite(v);
const ids=a=>Array.isArray(a)&&a.every(Number.isInteger)&&new Set(a).size===a.length;
const ports={jobs:ids,completed:ids,occupancy:v=>Number.isInteger(v)&&v>=0,roomTemperature:finite};
function port(name,value){if(!ports[name]?.(value))throw Error("Invalid port "+name);return copy(value);}
export const exchangeContract=Object.freeze([
 {from:"queue",to:"thermal",port:"jobs",unit:"job IDs",phase:"dispatch"},
 {from:"queue",to:"thermal",port:"occupancy",unit:"jobs",phase:"dispatch"},
 {from:"thermal",to:"queue",port:"completed",unit:"job IDs",phase:"advance"},
 {from:"thermal",to:"queue",port:"roomTemperature",unit:"°C",phase:"advance"}
]);
const initialQueue=()=>({waiting:[],active:[],cursor:0,started:0,completed:0,totalWait:0,totalService:0,lastCompleted:[],roomTemperature:null});
function admit(q,arrivals,t){while(q.cursor<arrivals.length&&arrivals[q.cursor].minute<=t+1e-10)q.waiting.push(arrivals[q.cursor++]);}
export const queueParticipant={
 id:"queue",
 dispatch(state,p,t){
  const q=copy(state);const started=[];
  while(q.active.length<p.servers&&q.waiting.length){
   const a=q.waiting.shift(),job={id:a.id,arrival:a.minute,start:t};q.active.push(job);started.push(job.id);q.started++;q.totalWait+=t-a.minute;
  }
  return {state:q,outputs:{jobs:q.active.map(x=>x.id),occupancy:q.active.length},started};
 },
 receive(state,outputs,arrivals,end){
  const q=copy(state),done=new Set(outputs.completed);
  for(const id of done)if(!q.active.some(x=>x.id===id))throw Error("Completion for unknown job");
  q.lastCompleted=[...done];for(const a of q.active)if(done.has(a.id)){q.completed++;q.totalService+=end-a.start;}
  q.active=q.active.filter(x=>!done.has(x.id));q.roomTemperature=outputs.roomTemperature;
  admit(q,arrivals,end);
  return q;
 }
};
// Exact evolution on a fixed-occupancy interval: dR/dt = v(A-R)+h*n,
// dT/dt = k(R-T). Completion is sampled at boundaries; no energy conservation claim.
export function thermalStep(room,temperature,p,n,dt){
 const v=p.ventilation,k=p.rate,eq=p.ambient+p.heatPerJob*n/v;
 const ev=Math.exp(-v*dt),ek=Math.exp(-k*dt);
 const forcing=Math.abs(k-v)<1e-10?k*dt*ek:k*(ev-ek)/(k-v);
 return {room:eq+(room-eq)*ev,temperature:eq+(temperature-eq)*ek+(room-eq)*forcing};
}
export const thermalParticipant={
 id:"thermal",
 advance(state,inputs,p){
  if(inputs.occupancy!==inputs.jobs.length)throw Error("Occupancy port mismatch");
  const live=new Map(state.jobs.map(j=>[j.id,j.temperature]));
  for(const id of live.keys())if(!inputs.jobs.includes(id))throw Error("Physical job lost");
  const room=thermalStep(state.room,p.initial,p,inputs.occupancy,p.dt).room;
  const completed=[],jobs=[],samples=[];
  for(const id of inputs.jobs){
   const temperature=thermalStep(state.room,live.get(id)??p.initial,p,inputs.occupancy,p.dt).temperature;
   if(!finite(temperature))throw Error("Nonfinite thermal state");
   samples.push({id,temperature});if(temperature<=p.target+1e-10)completed.push(id);else jobs.push({id,temperature});
  }
  return {state:{room,jobs},outputs:{completed,roomTemperature:room},samples};
 }
};
export function advanceTick(checkpoint,p,arrivals,participants={queue:queueParticipant,thermal:thermalParticipant}){
 const t=checkpoint.minute,end=t+p.dt;
 const d=participants.queue.dispatch(checkpoint.queue,p,t);
 const inputs={jobs:port("jobs",d.outputs.jobs),occupancy:port("occupancy",d.outputs.occupancy)};
 const a=participants.thermal.advance(checkpoint.thermal,inputs,p);
 const outputs={completed:port("completed",a.outputs.completed),roomTemperature:port("roomTemperature",a.outputs.roomTemperature)};
 const q=participants.queue.receive(d.state,outputs,arrivals,end);
 const physical=a.state;
 if(q.active.length!==physical.jobs.length||q.active.some(x=>!physical.jobs.some(j=>j.id===x.id)))throw Error("Cross-engine state mismatch");
 if(q.cursor!==q.waiting.length+q.active.length+q.completed||q.started!==q.active.length+q.completed)throw Error("Job conservation violated");
 return {tick:checkpoint.tick+1,minute:end,queue:q,thermal:physical,exchange:{interval:[t,end],occupancy:inputs.occupancy,started:d.started,completed:outputs.completed,roomTemperature:outputs.roomTemperature,samples:a.samples}};
}
export function initialCheckpoint(p,arrivals){
 const q=initialQueue();admit(q,arrivals,0);q.roomTemperature=p.ambient;
 return {tick:0,minute:0,queue:q,thermal:{room:p.ambient,jobs:[]},exchange:null};
}
function metrics(checkpoints){
 const s=checkpoints.at(-1),q=s.queue;
 return {arrived:q.cursor,started:q.started,completed:q.completed,waiting:q.waiting.length,active:q.active.length,unfinished:q.waiting.length+q.active.length,
 meanWaitStarted:q.started?q.totalWait/q.started:null,meanServiceCompleted:q.completed?q.totalService/q.completed:null,
 peakRoom:Math.max(...checkpoints.map(c=>c.thermal.room)),peakWaiting:Math.max(...checkpoints.map(c=>c.queue.waiting.length)),
 oldestWaiting:q.waiting.length?s.minute-q.waiting[0].minute:0,throughputPerHour:q.completed*60/s.minute};
}
function finish(p,arrivals,checkpoints,interventions,parent){
 const last=checkpoints.at(-1),result={schemaVersion:"oracle.cosimulation.v1",status:last.minute===p.horizon?"completed":"paused",parameters:copy(p),arrivals:copy(arrivals),checkpoints,interventions,parent,metrics:metrics(checkpoints),contract:exchangeContract,
 limitations:["Fixed communication step; completion detected at step boundaries.","Heat load is an illustrative occupancy-dependent source, not an energy-conserving thermal model.","Mean wait describes started jobs; unfinished jobs are reported separately.","One seeded arrival path; not a calibrated forecast."]};
 result.receipt=sha256(JSON.stringify({parameters:result.parameters,arrivals:result.arrivals,checkpoints:result.checkpoints,interventions,parent}));
 return result;
}
export function simulateFeedback(input,{stopTick}={}){
 const p=validateFeedback(input),arrivals=makeArrivals(p),checkpoints=[initialCheckpoint(p,arrivals)];
 const limit=stopTick??p.horizon/p.dt;
 if(!Number.isInteger(limit)||limit<1||limit>p.horizon/p.dt)throw Error("Invalid stop tick");
 for(let i=0;i<limit;i++)checkpoints.push(advanceTick(checkpoints.at(-1),p,arrivals));
 return finish(p,arrivals,checkpoints,[],null);
}
export function branchFeedback(parent,tick,patch){
 if(parent?.schemaVersion!=="oracle.cosimulation.v1"||!Number.isInteger(tick)||tick<0||tick>=parent.checkpoints.length)throw Error("Invalid branch checkpoint");
 if(!patch||Object.keys(patch).some(k=>!["ventilation","heatPerJob"].includes(k)))throw Error("Only future ventilation or heat load can change at a checkpoint");
 const interventions=parent.interventions.filter(x=>x.tick<tick).map(copy);
 const sameTick=Object.assign({},...parent.interventions.filter(x=>x.tick===tick).map(x=>x.patch),patch);
 const p=validateFeedback({...parent.parameters,...Object.assign({},...interventions.map(x=>x.patch)),...sameTick});
 const checkpoints=parent.checkpoints.slice(0,tick+1).map(copy);
 for(let i=tick;i<p.horizon/p.dt;i++)checkpoints.push(advanceTick(checkpoints.at(-1),p,parent.arrivals));
 return finish(parent.parameters,parent.arrivals,checkpoints,[...interventions,{tick,patch:copy(sameTick)}],{receipt:parent.receipt,tick});
}
export function compareFeedback(input){
 const p=validateFeedback(input);
 return [{label:"No occupancy heat",journey:simulateFeedback({...p,heatPerJob:0})},{label:"Feedback active",journey:simulateFeedback(p)},{label:"Improved ventilation",journey:simulateFeedback({...p,ventilation:Math.min(2,p.ventilation*2)})}];
}
