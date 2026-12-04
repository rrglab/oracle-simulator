const $=id=>document.getElementById(id);
const wait=async(predicate)=>{for(let i=0;i<400;i++){if(predicate())return;await new Promise(r=>setTimeout(r,25));}throw Error("selftest timeout: "+$("status").textContent);};
try{
 $("run").click();await wait(()=>$("status").textContent.startsWith("Completed"));
 if(!$("summary").querySelector("table")||!$("chart").querySelector("svg"))throw Error("missing result");
 $("pin").click();if(!$("reference").querySelector("table"))throw Error("reference missing");
 const input=$("assumption-increase");input.value="50";$("run").click();await wait(()=>$("status").textContent.startsWith("Completed"));if(JSON.parse($("raw").textContent).model.input.increase!==50)throw Error("assumption not applied");
 document.querySelector('[data-mode="explore"]').click();$("load-example").click();await wait(()=>$("json").value.length>100);
 $("run").click();await wait(()=>$("status").textContent.startsWith("Completed"));if(!JSON.parse($("raw").textContent).result.receiptHash)throw Error("no exploration receipt");
 document.querySelector('[data-mode="discover"]').click();$("load-example").click();await wait(()=>$("json").value.length>100);
 $("run").click();await wait(()=>$("status").textContent.startsWith("Completed"));if(!JSON.parse($("raw").textContent).result.mechanism)throw Error("no supported mechanism");
 $("explore-hypothesis").click();
 if(JSON.parse($("json").value).mechanisms.length!==1)throw Error("hypothesis not inserted");
 $("run").click();await wait(()=>$("status").textContent.startsWith("Completed"));
 if(JSON.parse($("raw").textContent).result.hypotheses[0].status!=="untested")throw Error("hypothesis status lost");
 document.querySelector('[data-mode="discover"]').click();$("load-example").click();await wait(()=>$("json").value.length>100);
 $("run").click();await wait(()=>$("status").textContent.startsWith("Completed"));
 $("json").value="{bad";$("run").click();await wait(()=>$("status").dataset.error==="true");
 document.body.dataset.selftest="passed";
}catch(e){document.body.dataset.selftest="failed";document.body.dataset.error=e.message;}
