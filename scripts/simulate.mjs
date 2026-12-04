import {readFileSync} from "node:fs";
import {simulateQuestion,explore,discover,replay,proposeModel,modelPrompt} from "../src/index.mjs";
const [mode,arg,extra]=process.argv.slice(2);
const read=p=>JSON.parse(readFileSync(p,"utf8"));
try{
 let result;
 if(mode==="question"&&arg)result=await simulateQuestion(arg,extra?read(extra):{});
 else if(mode==="propose"&&arg)result=await proposeModel(arg);
 else if(mode==="prompt"&&arg){console.log(modelPrompt(arg));process.exit(0);}
 else if(mode==="explore"&&arg)result=explore(read(arg),extra?Number(extra):200);
 else if(mode==="discover"&&arg)result=discover(read(arg));
 else if(mode==="replay"&&arg&&extra)result=replay(read(arg),read(extra));
 else throw Error("Usage: simulate -- question QUESTION [assumptions.json] | propose QUESTION | prompt QUESTION | explore MODEL.json [budget] | discover OBSERVATIONS.json | replay MODEL.json CANDIDATE.json");
 console.log(JSON.stringify(result,null,2));
}catch(e){console.error(e.message);process.exitCode=1;}
