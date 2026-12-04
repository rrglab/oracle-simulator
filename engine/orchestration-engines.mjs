import {EngineRegistry,compose,runOrchestration,branchOrchestration} from "./orchestrator.mjs";
const port=(semantic,unit,type="number")=>({semantic,unit,type});
const range=(v,lo,hi,label)=>{if(typeof v!=="number"||!Number.isFinite(v)||v<lo||v>hi)throw Error("Invalid "+label);return v;};
const inflow=port("waterInflow","L/day"),requested=port("waterDemand","L/day"),storage=port("waterStorage","L"),deficit=port("waterDeficit","L");
export function createWaterRegistry(){
 const r=new EngineRegistry();
 r.register({id:"climate",version:"1",capabilities:["water-supply"],inputs:{},outputs:{inflow},
  mutable:["dryInflow"],init(c){this.validate(c);return {elapsed:0};},validate(c){range(c.normalInflow,0,10000,"normal inflow");range(c.dryInflow,0,10000,"dry inflow");range(c.dryDay,0,365,"dry day");},
  step(s,i,c,t){this.validate(c);return {state:{elapsed:t.time+t.dt},outputs:{inflow:t.time>=c.dryDay?c.dryInflow:c.normalInflow}};}});
 r.register({id:"demand",version:"1",capabilities:["adaptive-demand"],inputs:{storage},outputs:{requested},mutable:["conservation"],
  init(c){this.validate(c);return {requestedTotal:0};},validate(c){range(c.base,0,10000,"base demand");range(c.threshold,0,100000,"threshold");range(c.conservation,0,1,"conservation");},
  step(s,i,c,t){this.validate(c);const q=c.base*(i.storage<c.threshold?1-c.conservation:1);return {state:{requestedTotal:s.requestedTotal+q*t.dt},outputs:{requested:q}};}});
 r.register({id:"reservoir",version:"1",capabilities:["water-storage"],inputs:{inflow,requested},outputs:{storage,deficit},mutable:[],
  init(c){range(c.initial,0,100000,"initial storage");return {storage:c.initial,deficit:0,supplied:0,inflowTotal:0};},
  step(s,i,c,t){const available=s.storage+i.inflow*t.dt,used=Math.min(available,i.requested*t.dt),next={storage:available-used,deficit:s.deficit+i.requested*t.dt-used,supplied:s.supplied+used,inflowTotal:s.inflowTotal+i.inflow*t.dt};return {state:next,outputs:{storage:next.storage,deficit:next.deficit}};}});
 return r;
}
export const waterDefaults=Object.freeze({initial:1000,normalInflow:80,dryInflow:40,dryDay:5,base:100,threshold:300,conservation:.5,days:30});
export function waterPlan(input=waterDefaults,registry=createWaterRegistry()){
 const p={...waterDefaults,...input};range(p.days,1,365,"days");if(!Number.isInteger(p.days))throw Error("Days must be integer");
 return compose(registry,{dt:1,steps:p.days,nodes:[
  {id:"supply",capability:"water-supply",config:{normalInflow:p.normalInflow,dryInflow:p.dryInflow,dryDay:p.dryDay}},
  {id:"demand",capability:"adaptive-demand",config:{base:p.base,threshold:p.threshold,conservation:p.conservation}},
  {id:"storage",capability:"water-storage",config:{initial:p.initial}}
 ],links:[{from:"storage",out:"storage",to:"demand",in:"storage",delay:1,initial:p.initial}]});
}
export function runWater(input=waterDefaults){const r=createWaterRegistry();return runOrchestration(r,waterPlan(input,r));}
export function branchWater(parent,at,conservation){return branchOrchestration(createWaterRegistry(),parent,at,{demand:{conservation}});}
