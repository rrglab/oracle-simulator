import {compileQuestion,constructModel} from "./engine/question.mjs";
import {runJourney,replayOutcome,syntheticObservations} from "./engine/simulation-core.mjs";
import {compareFeedback} from "./engine/cosimulation.mjs";
import {runWater} from "./engine/orchestration-engines.mjs";
import {explore,replay} from "./engine/vendor/idea-factory/index.js";
import {discover} from "./engine/vendor/idea-factory/discovery.js";

export function execute(request){
 switch(request.mode){
 case "question":{
  const plan=compileQuestion(request.question);
  if(plan.status!=="ready")return {plan,model:null,result:null};
  const model=constructModel(plan,request.patch??{});
  let result;
  switch(model.engine){
   case "composition.thermal-queue.v1":throw Error("Continuous SciPy solver requires the local CLI. Choose a browser-supported template or run npm run simulate.");
   case "cosimulation.thermal-queue.v1":result=compareFeedback(model.input);break;
   case "orchestrator.water.v1":result=runWater(model.input);break;
   default:result=runJourney(request.question,model.engine,model.input);
  }
  const trace=model.engine==="world.explore.v1"?replayOutcome(result):null;
  return {plan,model,result,trace};
 }
 case "explore":{
  const result=explore(request.problem,request.budget);
  return {result,trace:replay(request.problem,result.adaptive.best.candidate)};
 }
 case "discover":return {result:discover(request.observations)};
 case "sample-observations":return {observations:syntheticObservations(request.problem)};
 default:throw Error("Unsupported mode");
 }
}
if(typeof self!=="undefined"&&typeof document==="undefined")self.onmessage=e=>{
 try{self.postMessage({ok:true,value:execute(e.data)});}
 catch(error){self.postMessage({ok:false,error:String(error.message??error)});}
};
