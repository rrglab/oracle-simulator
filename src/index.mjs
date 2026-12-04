export {runQueue,simulateQueue,defaults} from "./core.mjs";
export {runJourney,branchJourney,replayOutcome,expandFromDiscovery} from "./simulation-core.mjs";
export {compileQuestion,constructModel} from "./question.mjs";
export {EngineRegistry,compose,runOrchestration,branchOrchestration,continueSegment} from "./orchestrator.mjs";
export {simulateFeedback,branchFeedback,compareFeedback,feedbackDefaults} from "./cosimulation.mjs";
export {runComposition,solveThermal,compositionDefaults} from "./composition.mjs";
export {runWater,branchWater,waterDefaults} from "./orchestration-engines.mjs";
export {runThermalOrchestration} from "./thermal-orchestration.mjs";
export {explore,replay,createTransitionModel} from "./vendor/idea-factory/index.js";
export {discover} from "./vendor/idea-factory/discovery.js";

import {compileQuestion,constructModel} from "./question.mjs";
import {runJourney} from "./simulation-core.mjs";
import {runComposition} from "./composition.mjs";
import {compareFeedback} from "./cosimulation.mjs";
import {runWater} from "./orchestration-engines.mjs";

export async function simulateQuestion(question,patch={}){
 const plan=compileQuestion(question);
 if(plan.status!=="ready")return {plan,model:null,result:null};
 const model=constructModel(plan,patch);
 let result;
 switch(model.engine){
  case "composition.thermal-queue.v1": result=await runComposition(question,model.input);break;
  case "cosimulation.thermal-queue.v1": result=compareFeedback(model.input);break;
  case "orchestrator.water.v1": result=runWater(model.input);break;
  default:result=runJourney(question,model.engine,model.input);
 }
 return {plan,model,result};
}

export {modelPrompt,validateProposal} from "./model-spec.mjs";
export {proposeModel,providerConfig} from "./model-provider.mjs";
