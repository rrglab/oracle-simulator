from pathlib import Path
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json, os, subprocess, shutil
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parent.parent
proposal={"status":"ready","notes":["Synthetic test assumptions"],"problem":json.loads((root/"src/examples/resource-dynamics.json").read_text())}
calls=[]
class Mock(BaseHTTPRequestHandler):
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        calls.append((self.path,self.headers.get("Authorization"),body))
        data=json.dumps({"choices":[{"message":{"content":json.dumps(proposal)}}]}).encode()
        self.send_response(200);self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
    def log_message(self,*args): pass
mock=ThreadingHTTPServer(("127.0.0.1",0),Mock)
Thread(target=mock.serve_forever,daemon=True).start()
node=os.environ.get("NODE","node")
env={**os.environ,"PORT":"0","ORACLE_MODEL_BASE_URL":f"http://127.0.0.1:{mock.server_port}/v1","ORACLE_MODEL_ID":"test-model","ORACLE_MODEL_API_KEY":"mock-only-secret"}
server=subprocess.Popen([node,"scripts/serve-web.mjs"],cwd=root,env=env,stdout=subprocess.PIPE,text=True)
try:
    url=server.stdout.readline().strip().split()[-1]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which("chromium"),headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
        page=browser.new_page(viewport={"width":390,"height":844});errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(url)
        page.locator("#question").fill("How might a distributed farm respond to resource losses?")
        page.locator("#model-tools summary").click()
        page.locator("#make-prompt").click()
        assert "distributed farm" in page.locator("#model-prompt").input_value()
        page.locator("#generate-model").click()
        expect(page.locator("#model-response")).not_to_have_value("",timeout=30000)
        assert len(calls)==1 and calls[0][0]=="/v1/chat/completions" and calls[0][1]=="Bearer mock-only-secret"
        assert "distributed farm" in calls[0][2]["messages"][1]["content"]
        page.locator("#review-model").click()
        assert len(page.locator("#json").input_value())>100
        page.locator("#run").click()
        expect(page.locator("#status")).to_contain_text("Completed.",timeout=30000)
        assert "receiptHash" in page.locator("#raw").text_content()
        assert "mock-only-secret" not in page.content()
        # portable response import, invalid proposal rejection, and no automatic provider calls
        page.locator('[data-mode="question"]').click()
        page.locator("#model-response").fill('{"status":"ready","problem":{"script":"bad"}}')
        page.locator("#review-model").click()
        expect(page.locator("#status")).to_have_attribute("data-error","true")
        page.locator("#model-response").fill(json.dumps(proposal))
        page.locator("#review-model").click();page.locator("#run").click()
        expect(page.locator("#status")).to_contain_text("Completed.",timeout=30000)
        assert len(calls)==1 and not errors,errors
        # Cross-origin request rejected, no call to provider
        response=page.request.post(url+"api/model/propose",headers={"Origin":"https://external.invalid","Content-Type":"application/json"},data={"question":"test"})
        assert response.status==403 and len(calls)==1
        browser.close()
    print("Model browser: real HTTP mock provider, prompt, validation, simulation, manual import, rejection and cross-origin protection PASS")
finally:
    server.terminate();server.wait(timeout=5);mock.shutdown();mock.server_close()
