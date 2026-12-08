import {mkdir,rm,copyFile,cp,readFile,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url)),out=join(root,"dist");
await rm(out,{recursive:true,force:true});
await mkdir(join(out,"engine","vendor","idea-factory"),{recursive:true});
for(const f of ["core","simulation-core","cosimulation","orchestrator","orchestration-engines","question","browser-hash","model-spec"])
 await copyFile(join(root,"src",f+".mjs"),join(out,"engine",f+".mjs"));
for(const f of ["index.js","discovery.js"]){
 const original=await readFile(join(root,"src","vendor","idea-factory",f),"utf8");
 await writeFile(join(out,"engine","vendor","idea-factory",f),original.replace('from "node:crypto"','from "../../browser-hash.mjs"'));
}
for(const f of ["LICENSE","provenance.json"])
 await copyFile(join(root,"src","vendor","idea-factory",f),join(out,"engine","vendor","idea-factory",f));
await cp(join(root,"src","examples"),join(out,"examples"),{recursive:true});
for(const f of ["index.html","style.css","app.mjs","worker.mjs","selftest.mjs","favicon.svg","sitemap.xml"])
 await copyFile(join(root,"web",f),join(out,f));
await copyFile(join(root,"LICENSE"),join(out,"LICENSE"));
await writeFile(join(out,".nojekyll"),"");
console.log("Static browser workbench built in dist/");
