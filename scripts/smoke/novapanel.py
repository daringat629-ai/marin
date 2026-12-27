import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOKEN = sys.argv[1]


class Panel(BaseHTTPRequestHandler):
    def allowed(self):
        if self.headers.get("Authorization") == f"Bearer {TOKEN}":
            return True
        self.answer(401, b"unauthorized\n", "text/plain")
        return False

    def answer(self, code, body, kind="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.allowed():
            self.answer(200, json.dumps({"up": 3, "total": 5, "services": [], "model": {"id": "chat", "remote": "test-model"}}).encode())

    def do_POST(self):
        if not self.allowed():
            return
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.path != "/api/chat":
            return self.answer(200, b'{"ok":true}')
        text = json.loads(body)["text"]
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()
        for part in ["Nova ", "heard: ", text]:
            self.wfile.write((json.dumps({"delta": part}) + "\n").encode())
            self.wfile.flush()
            time.sleep(0.3)
        self.wfile.write(b'{"done":true}\n')


ThreadingHTTPServer(("127.0.0.1", 8787), Panel).serve_forever()
