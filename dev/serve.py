"""Zeigt die App-Oberfläche im Browser: http://127.0.0.1:8200/?u=anna (nur Test)."""
import http.server, pathlib
A = pathlib.Path(__file__).resolve().parent.parent / "app/src/main/assets"
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=str(A), **k)
    def log_message(self, *a): pass
    def do_GET(self):
        p = self.path.split("?")[0]
        if p in ("/", "/mock.js"):
            b = (pathlib.Path(__file__).parent / "mock.js").read_bytes() if p == "/mock.js" else (A / "index.html").read_bytes().replace(b'<script src="app.js">', b'<script src="mock.js"></script>\n<script src="app.js">')
            self.send_response(200); self.send_header("Content-Type", "text/javascript" if p == "/mock.js" else "text/html; charset=utf-8"); self.end_headers(); self.wfile.write(b)
        else: super().do_GET()
http.server.ThreadingHTTPServer(("127.0.0.1", 8200), H).serve_forever()
