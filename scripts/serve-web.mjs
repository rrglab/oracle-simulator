import {providerConfig,proposeModel} from "../src/model-provider.mjs";
import {createServer} from "node:http";
import {readdir,readFile,stat} from "node:fs/promises";
import {join,extname} from "node:path";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../dist/",import.meta.url));
const types={".html":"text/html; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8"};
const files=new Map();
async function collect(dir,prefix=""){
 for(const entry of await readdir(dir,{withFileTypes:true})){
  const name=prefix+entry.name,path=join(dir,entry.name);
  if(entry.isDirectory())await collect(path,name+"/");
  else if(entry.isFile())files.set("/"+name,path);
 }
}
await collect(root);
if(!files.has("/index.html"))throw Error("Run npm run build first");
const port=Number(process.env.PORT??8080);
if(!Number.isInteger(port)||port<0||port>65535)throw Error("Invalid PORT");
const config=providerConfig();
let generating=false;
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,"http://127.0.0.1").pathname;
  const expected="http://127.0.0.1:"+server.address().port;
  const send=(code,body)=>{res.writeHead(code,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(body));};
  if(pathname==="/api/model/status"&&req.method==="GET")return send(200,{configured:!!config});
  if(pathname==="/api/model/propose"){
   if(req.method!=="POST")return send(405,{error:"POST required"});
   if(req.headers.host!==expected.slice(7)||req.headers.origin!==expected||req.headers["content-type"]!=="application/json")return send(403,{error:"Same-origin local request required"});
   if(!config)return send(503,{error:"No provider configured"});
   if(generating)return send(429,{error:"A proposal is already running"});
   generating=true;
   try{
    let chunks=[],size=0;
    for await(const chunk of req){size+=chunk.length;if(size>8000){send(413,{error:"Request too large"});return;}chunks.push(chunk);}
    const input=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!input||Object.keys(input).length!==1||typeof input.question!=="string")return send(400,{error:"Question required"});
    const controller=new AbortController();res.on("close",()=>controller.abort());
    const proposal=await proposeModel(input.question,config,{signal:controller.signal});
    return send(200,proposal);
   }catch(e){if(!res.destroyed)return send(422,{error:"Model proposal failed validation or provider request failed"});}
   finally{generating=false;}
  }
  if(!["GET","HEAD"].includes(req.method)){res.writeHead(405,{Allow:"GET, HEAD"});return res.end();}
  const parsed=new URL(req.url,"http://127.0.0.1");
  const path=files.get(parsed.pathname==="/"?"/index.html":parsed.pathname);
  if(!path){res.writeHead(404);return res.end("Not found");}
  const size=(await stat(path)).size;
  res.writeHead(200,{"Content-Type":types[extname(path)]??"text/plain; charset=utf-8","Content-Length":size,"X-Content-Type-Options":"nosniff","Cache-Control":"no-store","Referrer-Policy":"no-referrer"});
  res.end(req.method==="HEAD"?undefined:await readFile(path));
 }catch{if(!res.headersSent)res.writeHead(500);res.end();}
});
server.listen(port,"127.0.0.1",()=>console.log("Oracle Simulator: http://127.0.0.1:"+server.address().port+"/"));
