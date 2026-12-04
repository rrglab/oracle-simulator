import {modelPrompt,validateProposal} from "./engine/model-spec.mjs";
import {compileQuestion} from "./engine/question.mjs";
const $=id=>document.getElementById(id);
let proposalNotes=null,mode="question",plan=null,current=null,reference=null,worker=null,serial=0,abortCurrent=null;
const colors=["#087e78","#b66b27","#4869ad","#9b508e"];
const fmt=x=>x===null||x===undefined?"—":typeof x==="number"?Number.isFinite(x)?Number(x.toPrecision(5)).toLocaleString("en-US",{maximumFractionDigits:6}):"—":String(x);
function node(tag,text,parent){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(parent)parent.append(n);return n;}
function status(message,error=false){$("status").textContent=message;$("status").dataset.error=String(error);}
function busy(on){$("run").disabled=on;$("cancel").disabled=!on;$("prepare").disabled=on;$("load-example").disabled=on;}
function stop(){serial++;if(abortCurrent)abortCurrent();worker?.terminate();worker=null;busy(false);}
function request(data){
 stop();busy(true);const token=serial;
 return new Promise((resolve,reject)=>{
  const w=new Worker("./worker.mjs",{type:"module"});worker=w;
  const timer=setTimeout(()=>finish(new Error("Simulation exceeded the 30-second browser budget.")),30000);
  let finished=false;
  function finish(error,value){if(finished)return;finished=true;clearTimeout(timer);w.terminate();if(token!==serial){const e=new Error("Cancelled");e.name="AbortError";return reject(e);}abortCurrent=null;worker=null;busy(false);error?reject(error):resolve(value);}
  abortCurrent=()=>{abortCurrent=null;finish(new Error("Cancelled"));};
  w.onmessage=e=>e.data.ok?finish(null,e.data.value):finish(new Error(e.data.error));
  w.onerror=e=>finish(new Error(e.message||"Worker failed"));
  w.postMessage(data);
 });
}
function prepare(){
 $("assumptions").replaceChildren();
 try{
  plan=compileQuestion($("question").value);
  if(plan.status!=="ready"){status(plan.reason,true);return false;}
  node("h3","Assumptions", $("assumptions"));
  for(const field of plan.fields){
   const wrap=node("div",undefined,$("assumptions")),l=node("label",field.label,wrap);
   const inp=node("input",undefined,wrap);inp.id="assumption-"+field.id;inp.type="number";inp.step="any";inp.min=field.min;inp.max=field.max;inp.value=field.value;inp.dataset.field=field.id;l.htmlFor=inp.id;
   const source=node("small",field.source+(field.unit?" · "+field.unit:""),wrap);
   inp.oninput=()=>{source.textContent=(inp.valueAsNumber===field.value?field.source:"User override")+(field.unit?" · "+field.unit:"");};
  }
  node("p",plan.notes.join(" "),$("assumptions")).className="muted";
  status("Model prepared. Review assumptions before running.");return true;
 }catch(e){plan=null;status(e.message,true);return false;}
}
function patch(){
 return Object.fromEntries([...$("assumptions").querySelectorAll("input")].map(i=>{
  if(i.value===""||!Number.isFinite(i.valueAsNumber)||!i.checkValidity())throw Error("Invalid assumption: "+i.dataset.field);
  return [i.dataset.field,i.valueAsNumber];
 }));
}
function setMode(next){
 proposalNotes=null;stop();mode=next;for(const b of document.querySelectorAll("[data-mode]"))b.setAttribute("aria-pressed",String(b.dataset.mode===mode));
 $("question-input").hidden=mode!=="question";$("json-input").hidden=mode==="question";$("budget-field").hidden=mode!=="explore";
 $("input-title").textContent={question:"Question",explore:"Scenario model",discover:"Observation data"}[mode];
 $("run").textContent=mode==="discover"?"Discover mechanism":"Run simulation";
 $("json").value="";status("Choose an example or provide your own input.");
}
async function loadExample(){
 const token=++serial;try{
  const name=mode==="discover"?"resource-dynamics":$("example").value;
  const res=await fetch("examples/"+name+".json");if(!res.ok)throw Error("Example unavailable");
  const problem=await res.json();if(token!==serial)return;
  if(mode==="discover"){
   const value=await request({mode:"sample-observations",problem});$("json").value=JSON.stringify(value.observations,null,2);
  }else $("json").value=JSON.stringify(problem,null,2);
  status("Synthetic example loaded. Review the assumptions.");
 }catch(e){if(e.name!=="AbortError")status(e.message,true);}
}
function summaryOf(value){
 const result=value.result;
 if(!result)return {title:"No supported model",rows:[],headers:[],series:[]};
 if(Array.isArray(result)&&result[0]?.journey){
  return {title:"Coupled thermal and queue scenarios",headers:["Scenario","Completed","Mean wait (min)","Peak room (°C)","Unfinished"],
   rows:result.map(r=>[r.label,r.journey.metrics.completed,r.journey.metrics.meanWaitStarted,r.journey.metrics.peakRoom,r.journey.metrics.unfinished]),
   series:result.map(r=>({label:r.label,points:r.journey.checkpoints.map(c=>[c.minute,c.queue.waiting.length])})),axis:"Waiting jobs"};
 }
 if(result.schemaVersion==="oracle.orchestrated-journey.v1"){
  const last=result.checkpoints.at(-1).states.storage;
  return {title:"Adaptive reservoir",headers:["Metric","Value"],rows:Object.entries(last),series:[{label:"Storage",points:result.checkpoints.map(c=>[c.time,c.states.storage.storage])}],axis:"Liters"};
 }
 const actual=result.events?.at(-1)?.state?.results??result;
 if(Array.isArray(actual)&&actual[0]?.timeline){
  return {title:"Queue scenarios · finite observation window",headers:["Scenario","Mean wait (min)","P90 (min)","Utilization (%)","Samples"],
   rows:actual.map(r=>[r.label,r.mean,r.p90,r.utilization*100,r.sample]),
   series:actual.map(r=>({label:r.label,points:r.timeline.map(c=>[c.minute,c.waiting])})),axis:"Waiting jobs · first seeded path"};
 }
 if(actual.adaptive&&actual.random){
  const trace=value.trace,metric=Object.keys(trace?.policies?.[0]?.history?.[0]??{})[0];
  return {title:"Scenario exploration · adaptive adverse scenario",headers:["Policy","Nominal score","Worst score","Best score"],
   rows:actual.baseline.map((r,i)=>[r.policy,r.score,actual.adaptive.worstByPolicy[i].outcome.score,actual.adaptive.bestByPolicy[i].outcome.score]),
   series:metric?trace.policies.map(p=>({label:p.outcome.policy,points:p.history.map((v,i)=>[i+1,v[metric]])})):[],axis:metric};
 }
 if(actual.holdout){
  const h=actual.holdout;
  return {title:actual.status,headers:["Holdout metric","Value"],rows:[["Baseline MSE",h.baselineMse],["Constant correction MSE",h.constantMse],["Candidate MSE",h.correctedMse],["Improved groups",h.improvedGroups],["Groups",h.groups],["Improvement over best control (%)",h.improvementOverBestControl===null?null:100*h.improvementOverBestControl]],series:[]};
 }
 return {title:"Simulation completed",headers:[],rows:[],series:[]};
}
function table(parent,headers,rows){
 if(!headers.length)return;const w=node("div",undefined,parent);w.className="table-wrap";
 const t=node("table",undefined,w),h=node("tr",undefined,node("thead",undefined,t));headers.forEach(x=>node("th",x,h));
 const b=node("tbody",undefined,t);for(const row of rows){const tr=node("tr",undefined,b);for(const cell of row)node("td",fmt(cell),tr);}
}
function svg(tag,attrs,parent){const n=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));parent?.append(n);return n;}
function chart(parent,series,axis){
 parent.replaceChildren();if(!series.length)return;
 const points=series.flatMap(s=>s.points).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y));if(!points.length)return;
 node("h3",axis,parent);const w=650,h=240,m={l:76,r:14,t:14,b:31},xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 let a=Math.min(...xs),b=Math.max(...xs),c=Math.min(...ys),d=Math.max(...ys);if(a===b)b=a+1;if(c===d){c-=1;d+=1;}
 const X=x=>m.l+(x-a)/(b-a)*(w-m.l-m.r),Y=y=>h-m.b-(y-c)/(d-c)*(h-m.t-m.b);
 const frame=node("div",undefined,parent);frame.className="chart";const s=svg("svg",{viewBox:"0 0 "+w+" "+h,role:"img","aria-label":axis+" over simulation time"},frame);
 for(let i=0;i<=4;i++){const v=c+(d-c)*i/4,y=Y(v);svg("line",{x1:m.l,y1:y,x2:w-m.r,y2:y,stroke:"#d8e1e5"},s);svg("text",{x:m.l-8,y:y+4,"text-anchor":"end","font-size":11,fill:"#536671"},s).textContent=fmt(v);}
 for(let i=0;i<=4;i++){const v=a+(b-a)*i/4;svg("text",{x:X(v),y:h-7,"text-anchor":"middle","font-size":11,fill:"#536671"},s).textContent=fmt(v);}
 const legend=node("div",undefined,parent);legend.className="legend";
 series.forEach((r,i)=>{const color=colors[i%colors.length];svg("polyline",{points:r.points.filter(p=>p.every(Number.isFinite)).map(([x,y])=>X(x)+","+Y(y)).join(" "),fill:"none",stroke:color,"stroke-width":2.5},s);const l=node("span",r.label,legend);const k=node("span",undefined);k.className="key";l.prepend(k);});
}
function renderReference(){
 $("reference").replaceChildren();if(!reference)return;
 node("h3","Reference run · "+reference.summary.title,$("reference"));
 node("p","Prior run retained with its original assumptions. Compare only compatible metrics and units.",$("reference")).className="muted";
 table($("reference"),reference.summary.headers,reference.summary.rows);
}
function show(value,requestData){
 current={request:requestData,value,summary:summaryOf(value)};
 $("summary").replaceChildren();$("result-info").textContent=current.summary.title;
 table($("summary"),current.summary.headers,current.summary.rows);chart($("chart"),current.summary.series,current.summary.axis);
 $("explore-hypothesis").hidden=!(requestData.mode==="discover"&&value.result?.mechanism);
 $("raw").textContent=JSON.stringify(value,null,2);$("export").disabled=false;$("pin").disabled=!value.result;renderReference();
}
async function run(){
 try{
  let data;
  if(mode==="question"){
   if(!plan||plan.question!==$("question").value.trim()){if(!prepare())return;}
   data={mode,question:$("question").value,patch:patch()};
  }else{
   const raw=$("json").value;if(raw.length>1000000)throw Error("JSON exceeds 1 MB");
   const parsed=JSON.parse(raw);
   if(mode==="explore"){
    const b=$("budget").valueAsNumber;if(!Number.isInteger(b)||b<1||b>1000)throw Error("Choose a budget between 1 and 1000");
    data={mode,problem:parsed,budget:b,...(proposalNotes?{proposalNotes}: {})};
   }else data={mode,observations:parsed};
  }
  status("Running local simulation…");const value=await request(data);show(value,data);status(value.result?"Completed. Results are model-conditional."+(data.proposalNotes?" Original AI proposal assumptions (verify against edited model): "+data.proposalNotes.join(" | "):""):value.plan.reason,!value.result);
 }catch(e){if(e.name!=="AbortError")status(e.message,true);}
}
for(const b of document.querySelectorAll("[data-mode]"))b.onclick=()=>setMode(b.dataset.mode);
$("preset").onchange=()=>{$("question").value=$("preset").value;prepare();};
$("question").oninput=()=>{plan=null;$("assumptions").replaceChildren();};
$("prepare").onclick=prepare;$("run").onclick=run;$("cancel").onclick=()=>{stop();status("Cancelled.");};
$("load-example").onclick=loadExample;
$("file").onchange=async()=>{try{const f=$("file").files[0];if(!f)return;if(f.size>1000000)throw Error("File exceeds 1 MB");const t=await f.text();JSON.parse(t);$("json").value=t;status("JSON loaded. Review before running.");}catch(e){status(e.message,true);}finally{$("file").value="";}};
$("export").onclick=()=>{if(!current)return;const blob=new Blob([JSON.stringify({schemaVersion:"oracle.public-workbench.v1",request:current.request,...current.value,reference:reference?{request:reference.request,value:reference.value}:null},null,2)],{type:"application/json"});const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download="oracle-simulation.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$("explore-hypothesis").onclick=()=>{
 if(current?.request.mode!=="discover"||!current.value.result?.mechanism)return;
 const problem=structuredClone(current.request.observations.problem);
 problem.mechanisms.push(structuredClone(current.value.result.mechanism));
 setMode("explore");$("json").value=JSON.stringify(problem,null,2);
 status("Hypothesis added as an optional mechanism. This is not established causal evidence. Review and run.");
};
$("pin").onclick=()=>{if(current?.value.result){reference=structuredClone(current);$("clear-reference").disabled=false;renderReference();}};
$("clear-reference").onclick=()=>{reference=null;$("clear-reference").disabled=true;renderReference();};
$("make-prompt").onclick=()=>{try{$("model-prompt").value=modelPrompt($("question").value);$("model-prompt").select();status("Copy this prompt into your preferred AI model.");}catch(e){status(e.message,true);}};
$("review-model").onclick=()=>{try{
 const p=validateProposal($("model-response").value);
 if(p.status!=="ready"){status(p.reason,true);return;}
 setMode("explore");proposalNotes=p.notes;$("json").value=JSON.stringify(p.problem,null,2);
 status("AI-generated hypothesis. Review and edit before running. Original model assumptions: "+p.notes.join(" | "));
}catch(e){status(e.message,true);}};
if(["127.0.0.1","localhost"].includes(location.hostname)){
 fetch("/api/model/status").then(r=>r.ok?r.json():null).then(r=>{$("generate-model").hidden=!r?.configured;}).catch(()=>{});
}
$("generate-model").onclick=async()=>{
 const question=$("question").value;let token;
 try{modelPrompt(question);stop();busy(true);$("generate-model").disabled=true;
 const controller=new AbortController();token=serial;abortCurrent=()=>controller.abort();
 status("Requesting model proposal from configured provider…");
 const r=await fetch("/api/model/propose",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question}),signal:controller.signal});
 const p=await r.json();if(token!==serial)return;if(!r.ok)throw Error(p.error??"Provider error");
 $("model-response").value=JSON.stringify(validateProposal(p),null,2);status("Proposal received. Validate and review before running.");
 }catch(e){if(e.name!=="AbortError")status(e.message,true);}finally{$("generate-model").disabled=false;if(token===serial){abortCurrent=null;busy(false);}}
};
$("question").value=$("preset").value;prepare();
if(new URLSearchParams(location.search).has("selftest"))import("./selftest.mjs");
