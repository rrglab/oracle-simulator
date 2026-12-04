import {EngineRegistry,compose,runOrchestration} from "./orchestrator.mjs";
import {validateFeedback,makeArrivals,initialCheckpoint,queueParticipant,thermalParticipant} from "./cosimulation.mjs";
const port=(semantic,unit,type)=>({semantic,unit,type});
const queueState=port("queueState","state","record"),dispatchState=port("dispatchState","state","record");
const jobs=port("activeJobs","job IDs","ids"),occupancy=port("occupancy","jobs","count"),completed=port("completedJobs","job IDs","ids"),room=port("roomTemperature","°C","number");
export function createThermalRegistry(){
 const r=new EngineRegistry();
 r.register({id:"queue-dispatch",version:"1",capabilities:["dispatch"],inputs:{previous:queueState},outputs:{dispatchState,jobs,occupancy},
  init(){return {};},step(s,i,c,t){const d=queueParticipant.dispatch(i.previous,c.params,t.time);return {state:{started:d.started},outputs:{dispatchState:d.state,...d.outputs}};}});
 r.register({id:"thermal-advance",version:"1",capabilities:["thermal-dynamics"],inputs:{jobs,occupancy},outputs:{completed,roomTemperature:room},
  init(c){return {room:c.params.ambient,jobs:[]};},step(s,i,c,t){const a=thermalParticipant.advance(s,i,{...c.params,dt:t.dt});return {state:a.state,outputs:a.outputs};}});
 r.register({id:"queue-receive",version:"1",capabilities:["accounting"],inputs:{dispatchState,completed,roomTemperature:room},outputs:{queueState},
  init(c){return initialCheckpoint(c.params,c.arrivals).queue;},step(s,i,c,t){const q=queueParticipant.receive(i.dispatchState,{completed:i.completed,roomTemperature:i.roomTemperature},c.arrivals,t.time+t.dt);return {state:q,outputs:{queueState:q}};}});
 return r;
}
export function thermalPlan(input,registry=createThermalRegistry()){
 const p=validateFeedback(input),arrivals=makeArrivals(p),q=initialCheckpoint(p,arrivals).queue;
 return compose(registry,{dt:p.dt,steps:p.horizon/p.dt,nodes:[
  {id:"dispatch",capability:"dispatch",config:{params:p}},
  {id:"physics",capability:"thermal-dynamics",config:{params:p}},
  {id:"accounting",capability:"accounting",config:{params:p,arrivals}}
 ],links:[{from:"accounting",out:"queueState",to:"dispatch",in:"previous",delay:1,initial:q}]});
}
export function runThermalOrchestration(input){const r=createThermalRegistry();return runOrchestration(r,thermalPlan(input,r));}
