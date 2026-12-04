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
const server=createServer(async(req,res)=>{
 try{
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
