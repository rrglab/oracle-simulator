import {defaults,validate} from "./core.mjs";
import {waterDefaults,waterPlan} from "./orchestration-engines.mjs";
import {feedbackDefaults,validateFeedback} from "./cosimulation.mjs";
import {createTransitionModel} from "./vendor/idea-factory/index.js";
const number="(-?[0-9]+(?:[.,][0-9]+)?)";
const read=(s,pattern)=>{const m=s.match(pattern);return m?Number(m[1].replace(",",".")):undefined;};
const field=(id,label,value,min,max,unit,source="illustrative assumption")=>({id,label,value,min,max,unit,source});
const known=(id,label,value,fallback,min,max,unit)=>field(id,label,value??fallback,min,max,unit,value===undefined?"illustrative assumption":"extracted from question");
const objective=q=>/\b(why|hvorfor|how|hvordan)\b/i.test(q)?"mechanisms":/\b(when|når)\b/i.test(q)?"timing":/\b(if|hvis|dersom)\b/i.test(q)?"counterfactual":/\b(else|annet)\b/i.test(q)?"alternatives":"outcomes";
const make=(q,kind,fields,notes)=>({schemaVersion:"oracle.question.v1",status:"ready",question:q,kind,engine:kind==="queue"?"queue.discrete-event.v1":"world.explore.v1",intent:objective(q),fields,notes,origin:"local-domain-template"});
export function compileQuestion(question){
 if(typeof question!=="string"||!question.trim()||question.length>1000)throw Error("Enter a question of 1–1000 characters");
 const q=question.trim(),s=q.toLowerCase(), n=(a,b)=>read(s,new RegExp(a+number+b,"i"));
 const candidates=[];
 if(/\b(queue|checkout|kø|ventetid|waiting times?)\b/i.test(s)||(/\b(wait(?:ing)?|venting)\b/i.test(s)&&/\b(demand|capacity|arrivals?|service|customers?|patients?|line|etterspørsel|kapasitet|ankomst|kunder|pasienter)\b/i.test(s)))candidates.push("queue");
 if(/\b(cool|cools|cooling|heating|temperature|cool down|heat loss|temperatur|avkjøling|nedkjøling|oppvarming)\b/i.test(s))candidates.push("thermal");
 if(/\b(reservoir|water tank|water storage|water supply|rainwater|vannmagasin|vanntank|vannforsyning)\b/i.test(s))candidates.push("water");
 if(/\b(adoption|diffusion|adopt a|technology adoption|spread of an idea|adopsjon|spredning av en idé)\b/i.test(s))candidates.push("adoption");
 if(candidates.length===2&&candidates.includes("thermal")&&candidates.includes("queue")&&/\b(feedback|ventilation|heat load|overheating|room heat|tilbakekobling|ventilasjon|varmebelastning|overoppheting)\b/i.test(s)){
  const d=feedbackDefaults;
  const fields=[
   known("initial","Initial product temperature",n("(?:from|fra)\\s*","\\s*°?\\s*c"),d.initial,-100,250,"°C"),
   known("ambient","Outdoor ambient",n("(?:ambient|outdoor|omgivelsestemperatur)\\s*(?:of|is|på|er)?\\s*","\\s*°?\\s*c"),d.ambient,-100,250,"°C"),
   known("target","Completion temperature",n("(?:to|target|til)\\s*","\\s*°?\\s*c"),d.target,-100,250,"°C"),
   field("rate","Product heat exchange",d.rate,.001,2,"1/min"),
   field("ventilation","Room ventilation coefficient",d.ventilation,.005,2,"1/min"),
   field("heatPerJob","Heat load per active job",d.heatPerJob,0,5,"°C/min"),
   known("arrival","Arrivals per hour",n("","\\s*(?:arrivals?|jobs?|ankomster|jobber)\\s*(?:per|/|i)\\s*(?:hour|time)"),d.arrival,.1,30,"/h"),
   known("servers","Parallel service points",n("","\\s*(?:service points?|servers?|stations?|betjeningspunkter)"),d.servers,1,8,"jobs"),
   known("horizon","Observation window",n("","\\s*(?:minutes?|minutter)\\s*(?:of observation|observation|observasjon)"),d.horizon,10,480,"min"),
   field("dt","Communication step",d.dt,.25,2,"min"),
   field("seed","Arrival seed",d.seed,0,4294967295,"")
  ];
  return {schemaVersion:"oracle.question.v1",status:"ready",question:q,kind:"feedback",engine:"cosimulation.thermal-queue.v1",intent:objective(q),fields,notes:["Queue occupancy changes room heat; physical temperature determines job completion.","Compare no occupancy heat, active feedback and doubled ventilation, using identical arrivals.","Cooling model is illustrative; occupancy heat is an imposed source, not a measured energy balance. Completion occurs at communication boundaries."],origin:"local-domain-template"};
 }
 if(candidates.length===2&&candidates.includes("thermal")&&candidates.includes("queue")&&/\b(service|processing|station|process|capacity|prosess|kapasitet|betjening)\b/i.test(s)){
  const t=compileQuestion(q.replace(/\b(wait(?:ing)?|times?|queue|checkout|kø|ventetid|venting)\b/gi," ").replace(/\b(adoption|reservoir)\b/gi," "));
  // Only the supported physical-to-service coupling is proposed, never arbitrary co-simulation.
  const qPlan=compileQuestion(q.replace(/\b(cool|cools|cooling|heating|temperature|heat loss|temperatur|avkjøling|nedkjøling|oppvarming)\b/gi," "));
  if(t.kind==="thermal"&&qPlan.kind==="queue"){
   const physical=t.fields.filter(x=>x.id!=="steps").map(x=>({...x,id:"thermal."+x.id,label:"Thermal: "+x.label}));
   const rate=physical.find(x=>x.id==="thermal.rate");rate.label="Thermal: continuous exchange rate";rate.unit="%/min";rate.min=.1;rate.max=200;rate.source="illustrative assumption";rate.value=15;
   const queue=qPlan.fields.filter(x=>x.id!=="service").map(x=>({...x,id:"queue."+x.id,label:"Queue: "+x.label}));
   return {schemaVersion:"oracle.question.v1",status:"ready",question:q,kind:"composition",engine:"composition.thermal-queue.v1",intent:objective(q),fields:[...physical,field("thermal.horizon","Thermal: maximum solver time",120,1,1440,"min"),...queue],notes:["Explicit hypothesis: physical target time determines average service duration.","SciPy continuous heat exchange feeds the discrete-event queue. Additional exponential service variability is assumed.","The solver requires the target to lie between initial and ambient temperature. Local server and SciPy are required."],origin:"local-domain-template"};
  }
 }
 if(candidates.length!==1)return {schemaVersion:"oracle.question.v1",status:"needs-model",question:q,intent:objective(q),reason:candidates.length?"Multiple phenomena match; select or describe the main outcome.":"No validated local template matches the phenomenon. A more specific question or explicit simulation model is needed.",candidates};
 const kind=candidates[0];
 if(kind==="queue"){
  let increase=n("(?:increase[sd]?|rise[sd]?|grow[sd]?|øker|stiger|økning på|vekst på)\\s*(?:by|med)?\\s*","\\s*%");
  const decrease=n("(?:decrease[sd]?|drop[sd]?|fall[sd]?|synker|reduseres)\\s*(?:by|med)?\\s*","\\s*%");
  if(decrease!==undefined)increase=-decrease;
  const arrivals=n("","\\s*(?:arrivals?|customers?|patients?|people|kunder|pasienter|ankomster)\\s*(?:per|/|i)\\s*(?:hour|time)");
  const service=n("","\\s*(?:minutes?|mins?|minutter|min)\\s*(?:per service|service time|per customer|per patient|per kunde|per pasient)");
  const servers=n("","\\s*(?:service points?|servers?|counters?|servicepunkter|betjeningspunkter)");
  const extra=n("(?:add|adding|legger til|øker med)\\s*","\\s*(?:extra |additional |ekstra )?(?:service points?|servers?|counters?|servicepunkter|betjeningspunkter)");
  return make(q,kind,[known("arrival","Arrivals per hour",arrivals,defaults.arrival,.1,120,"/h"),known("service","Mean service time",service,defaults.service,.1,120,"min"),known("servers","Current service points",extra===undefined?servers:n("(?:with|currently|med|har)\\s*","\\s*(?:service points?|servers?|counters?|servicepunkter|betjeningspunkter)"),defaults.servers,1,12,""),known("increase","Demand change",increase,defaults.increase,-90,300,"%"),known("extra","Additional service points",extra,defaults.extra,0,12,""),known("target","Wait target",undefined,defaults.target,1,120,"min"),known("hours","Observation window",n("","\\s*(?:hours?|timer)\\s*(?:of operation|observation|åpningstid)"),8,1,24,"h")],["Poisson arrivals, exponential service durations, identical service points.","Only the extracted values are supplied by the question; edit other assumptions.","No costs, priority queues or abandonment modeled."]);
 }
 if(kind==="thermal")return make(q,kind,[
  known("initial","Initial temperature",n("(?:from|initial(?:ly)?|fra|starttemperatur)\\s*","\\s*°?\\s*[cC]"),80,-100,250,"°C"),
  known("ambient","Ambient temperature",n("(?:ambient|room temperature|omgivelsestemperatur|romtemperatur)\\s*(?:of|is|på|er)?\\s*","\\s*°?\\s*[cC]"),20,-100,250,"°C"),
  known("rate","Heat exchange per step",n("","\\s*%\\s*(?:heat exchange|per step|per steg)"),15,1,45,"%"),known("steps","Time steps",n("","\\s*(?:steps?|steg|minutes?|minutter)"),20,1,120,"steps"),known("target","Target temperature",n("(?:to|target|til|måltemperatur)\\s*","\\s*°?\\s*[cC]"),30,-100,250,"°C")
 ],["Lumped Newtonian heat exchange; each step is an assumed equal interval.","Compare baseline heat exchange, reduced exchange and enhanced exchange.","Not a calibrated physical model; no phase transitions or geometry."]);
 if(kind==="water"&&/\b(feedback|adaptive|conservation|rationing|tilbakekobling|rasjonering|sparetiltak)\b/i.test(s)){
  const d=waterDefaults;
  return {schemaVersion:"oracle.question.v1",status:"ready",question:q,kind:"water-orchestration",engine:"orchestrator.water.v1",intent:objective(q),origin:"local-domain-template",fields:[
   known("initial","Initial storage",n("(?:starts? with|initial|starter med)\\s*","\\s*(?:liters?|litres?|liter|l)\\b"),d.initial,0,100000,"L"),
   field("normalInflow","Normal inflow",d.normalInflow,0,10000,"L/day"),
   field("dryInflow","Dry-period inflow",d.dryInflow,0,10000,"L/day"),
   field("dryDay","Dry period starts",d.dryDay,0,365,"day"),
   field("base","Normal demand",d.base,0,10000,"L/day"),
   field("threshold","Conservation threshold",d.threshold,0,100000,"L"),
   field("conservation","Demand reduction fraction",d.conservation,0,1,"fraction"),
   known("days","Horizon",n("","\\s*(?:days?|dager)"),d.days,1,365,"days")
  ],notes:["Oracle selects climate forcing, adaptive demand and reservoir engines by required capabilities.","Storage feeds the next day's demand policy. The remaining two links are inferred from matching typed ports.","Nonnegative storage and cumulative unmet demand; illustrative parameters, no physical reservoir capacity modeled."]};
 }
 if(kind==="water")return make(q,kind,[
  known("initial","Initial water storage",n("(?:initial|starts? with|starting with|starter med)\\s*","\\s*(?:liters?|litres?|liter|l)\\b"),1000,0,100000,"L"),
  known("inflow","Normal inflow per step",n("(?:inflow|tilførsel)\\s*(?:of|is|på|er)?\\s*","\\s*(?:liters?|litres?|liter|l)\\b"),80,0,10000,"L"),
  known("demand","Requested water per step",n("(?:demand|consumption|forbruk)\\s*(?:of|is|på|er)?\\s*","\\s*(?:liters?|litres?|liter|l)\\b"),100,0,10000,"L"),
  known("reduction","Dry-period inflow reduction",n("(?:reduction|decrease[sd]?|drop[sd]?|reduksjon|reduseres)\\s*(?:of|by|på|med)?\\s*","\\s*%"),40,0,100,"%"),
  known("saving","Demand reduction policy",n("(?:conserve|save|saving|spare|sparer)\\s*","\\s*%"),20,0,100,"%"),known("steps","Time steps",n("","\\s*(?:days?|dager|steps?|steg)"),20,1,120,"steps")
 ],["Signed reserve balance: negative means cumulative supply deficit, not negative physical water.","Each step uses a fixed inflow and demand; alternative dry-period assumption and conservation policy.","No overflow, evaporation, treatment constraints or changing demand."]);
 return make(q,kind,[
  known("population","Addressable population",n("","\\s*(?:people|persons|users|personer|brukere)"),1000,1,10000000,"people"),
  known("initial","Initial adopters",n("","\\s*(?:adopters|adoptører)"),20,0,10000000,"people"),
  known("rate","Baseline adoption per step",n("","\\s*%\\s*(?:adoption|adopt per|per step|per steg)"),8,.1,45,"%"),known("boost","Additional outreach effect",undefined,6,0,45,"%"),known("steps","Time steps",n("","\\s*(?:days?|weeks?|dager|uker|steps?|steg)"),20,1,120,"steps")
 ],["Linear transition of non-adopters into adopters with a constant per-step rate.","Alternative lower responsiveness and outreach policy; no peer network or churn.","Population counts represent expected values; no empirical calibration."]);
}
function values(plan,patch={}){
 const out={};
 for(const f of plan.fields){const v=Object.hasOwn(patch,f.id)?patch[f.id]:f.value;if(typeof v!=="number"||!Number.isFinite(v)||v<f.min||v>f.max)throw Error("Invalid "+f.label);out[f.id]=v;}
 for(const k of Object.keys(patch))if(!Object.hasOwn(out,k))throw Error("Unknown assumption: "+k);
 return out;
}
const rule=(id,metric,delta,source,scale)=>({id,effects:[{metric,delta,...(source===undefined?{}:{source,scale})}]});
function base(title,initial,weights,horizon,descriptors){return {schemaVersion:"exploration.v1",title,seed:42,horizon,objective:"both",initial,weights,worlds:[],mechanisms:[],policies:[],shocks:[],maxShocks:0,descriptors};}
export function constructModel(plan,patch={}){
 if(plan.status!=="ready"||plan.origin!=="local-domain-template")throw Error("No local model available");
 const v=values(plan,patch);
 if(plan.kind==="water-orchestration"){waterPlan(v);return {engine:plan.engine,input:v};}
 if(plan.kind==="feedback")return {engine:plan.engine,input:validateFeedback(v)};
 if(plan.kind==="composition"){
  const thermal={initial:v["thermal.initial"],ambient:v["thermal.ambient"],target:v["thermal.target"],rate:v["thermal.rate"]/100,horizon:v["thermal.horizon"]};
  const queue={...defaults};delete queue.service;
  for(const k of Object.keys(queue))if(Object.hasOwn(v,"queue."+k))queue[k]=v["queue."+k];
  validate({...queue,service:1});
  if(!(thermal.target>Math.min(thermal.initial,thermal.ambient)&&thermal.target<Math.max(thermal.initial,thermal.ambient)))throw Error("Thermal target must be between initial and ambient");
  return {engine:plan.engine,input:{thermal,queue}};
 }
 if(plan.kind==="queue")return {engine:plan.engine,input:validate({...defaults,...v})};
 if(!Number.isInteger(v.steps))throw Error("Time steps must be an integer");
 let p;
 if(plan.kind==="thermal"){
  const r=v.rate/100;
  const cooling=(id,k)=>rule(id,"temperature",k*v.ambient,"temperature",-k);
  p=base("Illustrative heat exchange",{temperature:v.initial},{temperature:v.initial>=v.ambient?-1:1},v.steps,[{metric:"temperature",width:1}]);
  p.worlds=[{id:"baseline",assumptions:["Baseline exchange"],rules:[cooling("exchange",r)]},{id:"insulated",assumptions:["Half baseline exchange"],rules:[cooling("exchange",r*.5)]}];
  p.policies=[{id:"unchanged",rules:[]},{id:"enhanced-exchange",rules:[cooling("additional-exchange",r*.5)]}];
  p.mechanisms=[{id:"air-movement",hypothesis:"Air movement increases heat exchange",nextTest:"Measure the actual cooling curve with and without airflow",rules:[cooling("airflow",r*.2)]}];
 }else if(plan.kind==="water"){
  p=base("Illustrative water supply balance",{reserve:v.initial},{reserve:1},v.steps,[{metric:"reserve",width:Math.max(1,v.demand)}]);
  const balance=(id,inflow)=>rule(id,"reserve",inflow-v.demand);
  p.worlds=[{id:"normal",assumptions:["Constant normal inflow"],rules:[balance("balance",v.inflow)]},{id:"dry",assumptions:["Reduced inflow"],rules:[balance("balance",v.inflow*(1-v.reduction/100))]}];
  p.policies=[{id:"unchanged",rules:[]},{id:"conserve",rules:[rule("saving","reserve",v.demand*v.saving/100)]}];
  p.shocks=[{id:"extra-loss",assumption:"Illustrative one-step loss equal to half initial demand",effects:[{metric:"reserve",delta:-v.demand*.5}]}];p.maxShocks=Math.min(3,v.steps);
 }else if(plan.kind==="adoption"){
  if(v.initial>v.population)throw Error("Initial adopters exceed population");
  const r=v.rate/100,b=v.boost/100;
  const transfer=(id,k)=>({id,effects:[{metric:"adopters",delta:0,source:"nonadopters",scale:k},{metric:"nonadopters",delta:0,source:"nonadopters",scale:-k}]});
  p=base("Illustrative adoption diffusion",{adopters:v.initial,nonadopters:v.population-v.initial},{adopters:1},v.steps,[{metric:"adopters",width:Math.max(1,v.population/20)}]);
  p.worlds=[{id:"baseline",assumptions:["Constant adoption probability"],rules:[transfer("adopt",r)]},{id:"low-response",assumptions:["Half adoption probability"],rules:[transfer("adopt",r*.5)]}];
  p.policies=[{id:"unchanged",rules:[]},{id:"outreach",rules:[transfer("outreach",b)]}];
 }else throw Error("Unknown template");
 createTransitionModel(p);
 return {engine:plan.engine,input:{problem:p,budget:200},target:plan.kind==="thermal"?v.target:undefined,assumptions:v};
}
