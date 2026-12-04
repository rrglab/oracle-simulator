import {engines as queueEngines,journey as queueJourney,fork as queueFork,interpret as interpretQueue} from "./core.mjs";
import {explore,replay,createTransitionModel} from "./vendor/idea-factory/index.js";
import {discover} from "./vendor/idea-factory/discovery.js";
export const registry=new Map(queueEngines);
export const upstreamRevision="7a45528f245e2e0328dd2cbf83121ce67103cf4c";
registry.set("world.explore.v1",{id:"world.explore.v1",name:"Dynamic world exploration",run:({problem,budget})=>explore(problem,budget),replay});
registry.set("world.discover.v1",{id:"world.discover.v1",name:"Missing mechanism discovery",run:({observations})=>discover(observations)});
export function selectEngine(question,inputSchema){
 if(typeof question!=="string"||!question.trim()||question.length>1000)throw Error("Enter a question of 1–1000 characters");
 // Explicit input schema takes precedence over keyword heuristics.
 if(inputSchema==="mechanism-discovery.v1")return {supported:true,engine:"world.discover.v1",basis:"Observation schema"};
 if(inputSchema==="exploration.v1")return {supported:true,engine:"world.explore.v1",basis:"Dynamic model schema"};
 if(inputSchema!==undefined)throw Error("Unknown input schema");
 const q=interpretQueue(question);
 return {...q,basis:"Bounded queue keyword routing; no general semantic inference"};
}
function emitJourney(question,engine,input,parent){
 if(!registry.has(engine))throw Error("Unknown engine");
 const events=[],state={engine,input:structuredClone(input),nodes:[],edges:[],results:null};
 const emit=(type,title,detail)=>events.push({index:events.length,type,title,detail,state:structuredClone(state)});
 emit("question","Question received",question);
 emit("engine","Engine selected",registry.get(engine).name+" · pinned Idea Factory engine "+upstreamRevision.slice(0,7));
 const p=engine==="world.explore.v1"?input.problem:input.observations.problem;
 // Validate structure through the real transition engine before recording model snapshots.
 createTransitionModel(p);
 const metrics=Object.keys(p.initial);
 state.nodes=metrics.map((k,i)=>({id:"metric:"+k,label:k,kind:"metric",initial:p.initial[k]}));
 emit("model","State variables","Initial state: "+JSON.stringify(p.initial));
 function addRules(items,kind){
  for(const item of items){
   const id=kind+":"+item.id;state.nodes.push({id,label:item.id,kind});
   for(const rule of item.rules)for(const effect of rule.effects){
    state.edges.push([id,"metric:"+effect.metric]);
    if(effect.source)state.edges.push(["metric:"+effect.source,"metric:"+effect.metric]);
    for(const c of rule.when??[])state.edges.push(["metric:"+c.metric,id]);
   }
  }
 }
 addRules(p.worlds,"world");emit("model","Alternative worlds",p.worlds.map(w=>w.id+": "+w.assumptions.join("; ")).join(" | "));
 addRules(p.mechanisms,"mechanism");addRules(p.policies,"policy");
 for(const shock of p.shocks){const id="shock:"+shock.id;state.nodes.push({id,label:shock.id,kind:"shock"});for(const e of shock.effects)state.edges.push([id,"metric:"+e.metric]);}
 emit("model","Mechanisms, policies and events",p.mechanisms.length+" supplied mechanisms, "+p.policies.length+" policies, "+p.shocks.length+" possible shocks.");
 if(engine==="world.explore.v1"){
  emit("experiment","Paired adaptive and random search",input.budget+" candidates per search, same policies; outcome diversity and counterfactual ablation.");
  state.results=registry.get(engine).run(input);
  emit("result","Search completed","Actual receipt: "+state.results.receiptHash+" · distinct outcome cells: "+state.results.adaptive.distinctCells);
 }else{
  emit("experiment","Training / holdout separation","Select symbolic residual structure on training groups, then test locked candidate on separate groups.");
  state.results=registry.get(engine).run(input);
  if(state.results.mechanism){const m=state.results.mechanism;addRules([m],"discovered");}
  emit("result","Discovery completed",state.results.status+" · actual receipt: "+state.results.receiptHash);
 }
 emit("interpretation","Interpretation and next experiments",state.results.limitation);
 return {schemaVersion:"oracle.journey.v2",question,engine,input:structuredClone(input),parent,events};
}
export function runJourney(question,engine,input,parent=null){
 if(typeof question!=="string"||!question.trim()||question.length>1000)throw Error("Invalid question");
 if(engine==="queue.discrete-event.v1")return queueJourney(question,input,parent);
 if(engine==="world.explore.v1"&&(!Number.isInteger(input.budget)||input.budget<1||input.budget>10000))throw Error("Invalid search budget");
 return emitJourney(question,engine,input,parent);
}
export function branchJourney(j,checkpoint,input){
 if(!Number.isInteger(checkpoint)||checkpoint<0||checkpoint>=j.events.length)throw Error("Invalid checkpoint");
 if(j.schemaVersion==="oracle.journey.v1")return queueFork(j,checkpoint,input);
 return runJourney(j.question,j.engine,input,{checkpoint,question:j.question,engine:j.engine,receipt:j.events.at(-1).state.results.receiptHash});
}
export function expandFromDiscovery(j,budget=200){
 if(j.engine!=="world.discover.v1")throw Error("Discovery journey required");
 const m=j.events.at(-1).state.results?.mechanism;if(!m)throw Error("No holdout-supported mechanism");
 const p=structuredClone(j.input.observations.problem);p.mechanisms.push(structuredClone(m));
 return runJourney(j.question,"world.explore.v1",{problem:p,budget},{checkpoint:j.events.length-1,engine:j.engine,receipt:j.events.at(-1).state.results.receiptHash});
}
export function replayOutcome(j,method="adaptive",direction="stress"){
 if(j.engine!=="world.explore.v1"||!["adaptive","random"].includes(method)||!["stress","opportunity"].includes(direction))throw Error("Invalid exploration replay");
 const r=j.events.at(-1).state.results[method];
 return replay(j.input.problem,(direction==="stress"?r.best:r.bestOpportunity).candidate);
}
export function syntheticObservations(problem){
 const p=structuredClone(problem);p.mechanisms=[];
 const step=createTransitionModel(p);
 const groups=split=>Array.from({length:3},(_,g)=>({id:split+g,transitions:Array.from({length:20},(_,i)=>{
  const before={reserve:50+g,demand:1+i%10,backlog:(i*7+g)%13},world=g%2,policy=i%2;
  const {snapshot,after}=step(before,world,policy);after.reserve+=snapshot.demand>=6?4:0;
  return {before,after,world,policy};
 })}));
 return {schemaVersion:"mechanism-discovery.v1",problem:p,target:"reserve",training:groups("training"),holdout:groups("holdout")};
}
