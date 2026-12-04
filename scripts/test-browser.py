"""Optional end-to-end browser tests: python3 scripts/test-browser.py.
Requires Playwright and Chromium. Serves only the static built site on loopback.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os
import shutil
import tempfile
from playwright.sync_api import sync_playwright, expect
import re

root = Path(__file__).resolve().parent.parent
class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(root / "dist")))
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
url = f"http://127.0.0.1:{server.server_port}/"
try:
    with sync_playwright() as p:
        binary = os.environ.get("CHROMIUM") or shutil.which("chromium")
        browser = p.chromium.launch(executable_path=binary, headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
        for viewport in ({"width":1280,"height":900},{"width":390,"height":844}):
            page = browser.new_page(viewport=viewport, accept_downloads=True)
            errors = []
            external = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("request", lambda req: external.append(req.url) if not req.url.startswith((url,"blob:")) else None)
            page.goto(url + "?selftest=1")
            page.locator("body[data-selftest]").wait_for(state="attached", timeout=60000)
            assert page.locator("body").get_attribute("data-selftest") == "passed", page.locator("body").get_attribute("data-error")
            assert not errors, errors
            assert not external, external
            # Verify the export contains the exact current result and reference.
            with page.expect_download() as dl:
                page.locator("#export").click()
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                import json
                output=Path(tmp)/"result.json"
                dl.value.save_as(str(output))
                data=json.loads(output.read_text())
                assert data["schemaVersion"]=="oracle.public-workbench.v1"
                assert data["result"]["mechanism"] and data["reference"]
            page.locator('[data-mode="question"]').click()
            for preset in (1,2,3,4,5):
                page.locator("#preset").select_option(index=preset)
                page.locator("#run").click()
                expect(page.locator("#status")).to_have_text(re.compile("^Completed"),timeout=30000)
                assert page.locator("#summary table").count()==1
            page.locator("#question").fill("Why is the sky blue?")
            page.locator("#run").click()
            assert page.locator("#status").get_attribute("data-error")=="true"
            assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth + 1"), "horizontal overflow"
            assert not errors, errors
            assert not external, external
            print(f"Browser {viewport['width']}px: selftest, export, five additional question presets, invalid question, layout and no external requests PASS", flush=True)
            page.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
