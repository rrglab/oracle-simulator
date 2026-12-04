import {MODEL_SYSTEM_PROMPT,modelPrompt,validateProposal} from "./model-spec.mjs";
export function providerConfig(env=process.env){
 const base=env.ORACLE_MODEL_BASE_URL,model=env.ORACLE_MODEL_ID;
 if(!base&&!model)return null;
 if(!base||!model)throw Error("Set ORACLE_MODEL_BASE_URL and ORACLE_MODEL_ID");
 const url=new URL(base);
 if(url.username||url.password||url.search||url.hash||!(url.protocol==="https:"||url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname)))throw Error("Provider must be HTTPS or HTTP loopback, without URL credentials");
 if(model.length>200)throw Error("Invalid model ID");
 return {url:base.replace(/\/+$/,"")+"/chat/completions",model,key:env.ORACLE_MODEL_API_KEY};
}
export async function proposeModel(question,config=providerConfig(),{fetcher=fetch,signal}={}){
 modelPrompt(question);if(!config)throw Error("No model provider configured");
 const timeout=AbortSignal.timeout(45000);
 const response=await fetcher(config.url,{method:"POST",redirect:"error",signal:signal?AbortSignal.any([signal,timeout]):timeout,headers:{"Content-Type":"application/json",...(config.key?{Authorization:"Bearer "+config.key}:{})},
 body:JSON.stringify({model:config.model,messages:[{role:"system",content:MODEL_SYSTEM_PROMPT},{role:"user",content:question.trim()}],temperature:0,max_tokens:4096})});
 if(!response.ok)throw Error("Model provider HTTP "+response.status);
 const reader=response.body.getReader();const decoder=new TextDecoder();let data="",bytes=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>256000)throw Error("Provider response exceeds limit");data+=decoder.decode(value,{stream:true});}data+=decoder.decode();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const content=JSON.parse(data)?.choices?.[0]?.message?.content;
 if(typeof content!=="string")throw Error("Provider did not return model JSON");
 return validateProposal(content);
}
