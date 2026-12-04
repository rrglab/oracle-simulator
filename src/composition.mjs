import {runJourney} from "./simulation-core.mjs";
import {validate} from "./core.mjs";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
const script=fileURLToPath(new URL("../adapters/scipy-thermal.py",import.meta.url));
const keys=["initial","ambient","target","rate","horizon"];
export function validateThermal(p){
 if(!p||Object.keys(p).some(k=>!keys.includes(k)))throw Error("Invalid thermal input");
 const bounds={initial:[-100,250],ambient:[-100,250],target:[-100,250],rate:[.001,2],horizon:[1,1440]};
 for(const [k,[lo,hi]] of Object.entries(bounds))if(typeof p[k]!=="number"||!Number.isFinite(p[k])||p[k]<lo||p[k]>hi)throw Error("Invalid thermal "+k);
 if(!(p.target>Math.min(p.initial,p.ambient)&&p.target<Math.max(p.initial,p.ambient)))throw Error("Target must be strictly between initial and ambient");
 return Object.fromEntries(keys.map(k=>[k,p[k]]));
}
export function solveThermal(input,{python="python3"}={}){
 const p=validateThermal(input);
 return new Promise((resolve,reject)=>{
  const child=spawn(python,[script],{stdio:["pipe","pipe","pipe"]});
  let out="",err="",settled=false;
  const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(result);};
  const timer=setTimeout(()=>{child.kill();finish(Error("SciPy solver timeout"));},15000);
  child.on("error",()=>finish(Error("SciPy Python runtime unavailable")));
  child.stdin.on("error",()=>finish(Error("SciPy input failed")));
  child.stdout.on("data",b=>{out+=b;if(out.length>100000){child.kill();finish(Error("Solver output limit"));}});
  child.stderr.on("data",b=>{err=(err+b).slice(-1000);});
  child.on("close",code=>{
   if(settled)return;
   try{
    const r=JSON.parse(out);
    if(code!==0||r.error)throw Error(r.error||"SciPy solver failed");
    if(r.engine!=="scipy.solve_ivp.RK45"||typeof r.version!=="string"||!Array.isArray(r.trajectory)||r.trajectory.length!==41||r.trajectory.some(x=>!Number.isFinite(x.minute)||!Number.isFinite(x.temperature))||(r.durationMinutes!==null&&(!Number.isFinite(r.durationMinutes)||r.durationMinutes<=0||r.durationMinutes>p.horizon)))throw Error("Invalid solver result");
    finish(null,r);
   }catch(e){finish(e);}
  });
  child.stdin.end(JSON.stringify(p));
 });
}
export const compositionDefaults={thermal:{initial:80,ambient:20,target:30,rate:.15,horizon:120},queue:{arrival:4,servers:1,increase:25,extra:1,target:15,hours:8,replications:100,seed:42}};
export async function runComposition(question,input,{solver=solveThermal}={}){
 if(typeof question!=="string"||!question.trim()||question.length>1000)throw Error("Invalid question");
 if(!input||Object.keys(input).some(k=>!["thermal","queue"].includes(k)))throw Error("Invalid composition input");
 const p=validateThermal(input.thermal),q=input.queue;
 if(!q||Object.keys(q).some(k=>!Object.hasOwn(compositionDefaults.queue,k)))throw Error("Invalid queue input");
 validate({...q,service:1});
 const events=[],state={nodes:[],edges:[],thermal:null,queue:null};
 const emit=(type,title,detail)=>events.push({index:events.length,type,title,detail,state:structuredClone(state)});
 emit("question","Question received",question);
 state.nodes.push({id:"thermal",label:"Thermal process"});
 emit("model","Physical model","Newtonian heat exchange; continuous time; rate per minute.");
 state.thermal=await solver(p);
 emit("result","Physical solver completed",state.thermal.engine+" "+state.thermal.version);
 if(state.thermal.durationMinutes===null){
  emit("interpretation","Cannot compose","Target not reached within horizon; service duration cannot be inferred.");
  return {schemaVersion:"oracle.composition.v1",status:"target-not-reached",question,input:structuredClone(input),events};
 }
 const service=state.thermal.durationMinutes;
 if(service<.1||service>120){
  emit("interpretation","Cannot compose","Physical duration outside validated queue engine range.");
  return {schemaVersion:"oracle.composition.v1",status:"duration-out-of-range",question,input:structuredClone(input),events};
 }
 state.nodes.push({id:"queue",label:"Service queue"});state.edges.push({from:"thermal",to:"queue",quantity:"service duration",unit:"minutes",value:service});
 emit("coupling","Engine coupling","Physical target time becomes mean service duration: "+service.toFixed(4)+" minutes.");
 const j=runJourney(question,"queue.discrete-event.v1",{...q,service});
 state.queue=j.events.at(-1).state.results;
 emit("result","Queue experiments completed","Three scenarios; "+q.replications+" paired replications.");
 emit("interpretation","Interpret outcomes","One-way coupling. Exponential service variability is an additional assumption, not an output of the ODE. No real-world calibration.");
 return {schemaVersion:"oracle.composition.v1",status:"completed",question,input:structuredClone(input),events};
}
