// Oracle Simulation Core: dependency-free engine registry and reproducible experiment.
export const defaults=Object.freeze({arrival:10,service:5,servers:1,increase:20,extra:1,target:15,hours:8,replications:100,seed:42});
export function validate(p){
  const limits={arrival:[.1,120],service:[.1,120],servers:[1,12],increase:[-90,300],extra:[0,12],target:[1,120],hours:[1,24],replications:[10,200],seed:[0,4294967295]};
  for(const [k,[lo,hi]] of Object.entries(limits)){
    if(typeof p[k]!=="number"||!Number.isFinite(p[k])||p[k]<lo||p[k]>hi)throw Error("Invalid "+k+" ("+lo+"–"+hi+")");
  }
  for(const k of ["servers","extra","replications","seed"])if(!Number.isInteger(p[k]))throw Error(k+" must be an integer");
  if(p.servers+p.extra>24)throw Error("Maximum 24 service points");
  if(p.arrival*(1+Math.max(0,p.increase)/100)*(p.hours+2)*p.replications>1e6)throw Error("Experiment exceeds computation budget");
  return {...p};
}
function rng(seed){return ()=>{let t=seed=(seed+0x6D2B79F5)>>>0;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)+0.5;};}
function exponential(next,mean){return -Math.log(next()/4294967296)*mean;}
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
function quantile(a,q){if(!a.length)return null;const s=[...a].sort((x,y)=>x-y);return s[Math.floor((s.length-1)*q)];}
export function simulateQueue({arrival,service,servers,hours,seed,target,warmup=120,trace=false}){
  const arrivals=rng(seed>>>0),services=rng((seed^0x9e3779b9)>>>0);
  const end=warmup+hours*60, available=Array(servers).fill(0),waits=[],events=[];
  let at=0, busy=0, count=0;
  while(true){
    at+=exponential(arrivals,60/arrival);if(at>=end)break;
    const duration=exponential(services,service);
    let j=0;for(let k=1;k<servers;k++)if(available[k]<available[j])j=k;
    const start=Math.max(at,available[j]),finish=start+duration;available[j]=finish;
    busy+=Math.max(0,Math.min(finish,end)-Math.max(start,warmup));
    if(at>=warmup){waits.push(start-at);count++;}
    if(trace){
      events.push({time:at-warmup,type:"arrival",id:count,wait:start-at});
      events.push({time:start-warmup,type:"start",id:count});
      events.push({time:finish-warmup,type:"finish",id:count});
    }
  }
  const timeline=[];
  if(trace){
    events.sort((a,b)=>a.time-b.time||({finish:0,arrival:1,start:2}[a.type]-{finish:0,arrival:1,start:2}[b.type]));
    let waiting=0,active=0,i=0;
    for(let t=0;t<=hours*60;t+=Math.max(1,hours*5)){
      while(i<events.length&&events[i].time<=t){
        const e=events[i++];if(e.type==="arrival")waiting++;else if(e.type==="start"){waiting--;active++;}else active--;
      }
      timeline.push({minute:t,waiting,busy:active});
    }
  }
  return {waits,count,mean:avg(waits),p90:quantile(waits,.9),over:waits.length?waits.filter(x=>x>target).length/waits.length:null,utilization:busy/(servers*hours*60),timeline};
}
export function runQueue(input){
  const p=validate(input),scenarios=[
    {id:"baseline",label:"Current demand",arrival:p.arrival,servers:p.servers},
    {id:"demand",label:"Changed demand",arrival:p.arrival*(1+p.increase/100),servers:p.servers},
    {id:"capacity",label:"Changed demand + capacity",arrival:p.arrival*(1+p.increase/100),servers:p.servers+p.extra}
  ];
  return scenarios.map(s=>{
    const runs=Array.from({length:p.replications},(_,i)=>simulateQueue({...p,...s,seed:(p.seed+i)>>>0,trace:i===0}));
    const waits=runs.flatMap(r=>r.waits),means=runs.map(r=>r.mean).filter(x=>x!==null);
    return {...s,mean:avg(waits),p90:quantile(waits,.9),over:waits.length?waits.filter(x=>x>p.target).length/waits.length:null,
      utilization:avg(runs.map(r=>r.utilization)),runMeanP10:quantile(means,.1),runMeanP90:quantile(means,.9),
      sample:waits.length,replications:p.replications,nonemptyRuns:means.length,offeredLoad:s.arrival*p.service/(60*s.servers),timeline:runs[0].timeline};
  });
}
export const engines=new Map([["queue.discrete-event.v1",{id:"queue.discrete-event.v1",name:"Discrete-event queue",questionTypes:["waiting","capacity","demand"],run:runQueue}]]);
export function interpret(question){
  const q=question.trim();
  if(!q||q.length>1000)throw Error("Enter a question of 1–1000 characters");
  if(!/wait|queue|capacity|arrival|service point|demand|charging|checkout/i.test(q))return {supported:false,question:q,reason:"This prototype only supports questions about queues, demand and service capacity."};
  const p={...defaults},m=q.match(/(?:demand|arrivals?)[^.!?]{0,45}?(?:rise|increase|grow|fall|decrease|drop|higher|lower|up|down)[^0-9]{0,15}(\d+(?:\.\d+)?)\s*%/i);
  if(m)p.increase=Number(m[1])*(/fall|decrease|drop|lower|down/i.test(m[0])?-1:1);
  return {supported:true,question:q,engine:"queue.discrete-event.v1",parameters:p,extracted:m?["Demand change: "+p.increase+"%"]:[],assumptions:"All other values are editable illustrative defaults; the full question has not been semantically interpreted."};
}
export function journey(question,p,parent=null){
  p=validate(p);
  const events=[];
  const emit=(type,title,detail,state)=>events.push({index:events.length,type,title,detail,state:structuredClone(state)});
  const state={nodes:[],edges:[],parameters:{...p},engine:null,results:null};
  emit("question","Question received",question,state);
  state.engine="queue.discrete-event.v1";
  emit("engine","Engine selected","Discrete-event queue; arrivals compete for finite capacity.",state);
  state.nodes.push({id:"demand",label:"Demand"},{id:"queue",label:"Waiting queue"});state.edges.push(["demand","queue"]);
  emit("model","World: demand and queue","Poisson arrivals; first-come, first-served.",state);
  state.nodes.push({id:"service",label:"Service points"},{id:"exit",label:"Completed"});state.edges.push(["queue","service"],["service","exit"]);
  emit("model","World: service and completion","Exponential service duration; identical independent service points.",state);
  state.nodes.push({id:"clock",label:"Time"},{id:"target",label:"Wait target"});state.edges.push(["clock","queue"],["queue","target"]);
  emit("assumptions","World: time and target","120-minute warm-up; "+p.hours+"-hour observation; "+p.target+"-minute wait target. Parameters are assumptions.",state);
  emit("experiment","Experiment specified","Current demand, changed demand, changed demand plus capacity. "+p.replications+" paired seeds per scenario.",state);
  state.results=engines.get(state.engine).run(p);
  emit("result","Simulation completed","Three scenarios executed. Waiting times measured for arrivals in the observation window, including those served later.",state);
  emit("interpretation","Compare outcomes","Inspect tail risk, utilization and variation. Results are conditional on this model, not forecasts.",state);
  return {schemaVersion:"oracle.journey.v1",question,parameters:p,parent,events};
}
export function fork(j,at,patch){
  if(!Number.isInteger(at)||at<0||at>=j.events.length)throw Error("Invalid checkpoint");
  return journey(j.question,{...j.events[at].state.parameters,...patch},{checkpoint:at,question:j.question,parameters:structuredClone(j.parameters)});
}
