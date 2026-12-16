#!/usr/bin/env python3
"""Serve the app to this Mac only (127.0.0.1) and keep the progress in progress/progress.json.
Started by "Open COMM 401.command". Standard library only.
  GET  /api/progress  -> {rev, answers, state}      PUT /api/progress {rev, state} -> {rev, answers}, or 409 when the file moved on
  POST /import        <- the "Move these answers" button of the file:// page; the app then merges them
Nothing is lost on a write: the new file replaces the old one in one step, and older copies go to progress/history/
(first write of each hour, and every write that holds fewer answers than before)."""
import hashlib, json, os, re, subprocess, sys, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("C401_PORT", "8461"))           # fixed: the browser ties its own copy to this address
DATA = os.environ.get("C401_DATA", os.path.join(ROOT, "progress"))
FILE, HIST = os.path.join(DATA, "progress.json"), os.path.join(DATA, "history")
SELF = f"http://127.0.0.1:{PORT}"
PAGES = {"/": "text/html; charset=utf-8", "/index.html": "text/html; charset=utf-8", "/icon.svg": "image/svg+xml", "/manifest.webmanifest": "application/manifest+json"}
LIMIT = 30_000_000
LOCK = threading.Lock()

def read():
    try:
        with open(FILE, "rb") as f: raw = f.read()
    except FileNotFoundError:
        return b"", ""
    return raw, hashlib.sha1(raw).hexdigest()

def valid(state):
    items = state.get("items") if isinstance(state, dict) else None
    return isinstance(items, dict) and all(isinstance(r, dict) and isinstance(r.get("hist"), list) for r in items.values())

def answers(state):
    return sum(len(r["hist"]) for r in state["items"].values())

def keep(name, raw):
    os.makedirs(HIST, exist_ok=True)
    p = os.path.join(HIST, name)
    if not os.path.exists(p):
        with open(p, "wb") as f: f.write(raw)

def write(state):
    old, _ = read()
    if old:
        keep(time.strftime("progress-%Y-%m-%d-%Hh.json"), old)
        try: fewer = answers(json.loads(old)) > answers(state)
        except Exception: fewer = True                     # unreadable old file: keep it too
        if fewer: keep(time.strftime("progress-%Y-%m-%d-%H%M%S-before-fewer.json"), old)
    os.makedirs(DATA, exist_ok=True)
    raw = json.dumps(state, ensure_ascii=False).encode()
    tmp = FILE + ".tmp"
    with open(tmp, "wb") as f:
        f.write(raw); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, FILE)
    return hashlib.sha1(raw).hexdigest()

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def out(self, code, body, ctype="application/json", extra=()):
        if not isinstance(body, bytes): body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store"); self.send_header("X-Frame-Options", "DENY")
        for k, v in extra: self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
    def guard(self, origins):
        if self.headers.get("Host") != f"127.0.0.1:{PORT}": self.close_connection = True; self.out(403, {"error": "host"}); return False
        if self.headers.get("Origin") not in origins: self.close_connection = True; self.out(403, {"error": "origin"}); return False
        return True
    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not 0 < n <= LIMIT: self.close_connection = True; self.out(413, {"error": "size"}); return None
        return self.rfile.read(n)
    def do_GET(self):
        path = self.path.split("?")[0]
        if self.headers.get("Host") == f"localhost:{PORT}": return self.out(302, b"", "text/plain", [("Location", SELF + "/")])
        if not self.guard((None, SELF)): return
        if path == "/api/ping": return self.out(200, {"app": "comm401", "root": ROOT})
        if path == "/api/progress":
            with LOCK: raw, rev = read()
            try:
                state = json.loads(raw) if raw else None
                if state is not None and not valid(state): raise ValueError
            except ValueError:                              # damaged file: set it aside, the browser copy refills it
                with LOCK: keep(time.strftime("progress-%Y-%m-%d-%H%M%S-damaged.json"), raw)
                state = None
            return self.out(200, {"rev": rev, "answers": answers(state) if state else 0, "state": state})
        m = re.fullmatch(r"/api/(received-[0-9a-f-]+\.json)", path)
        if m and os.path.exists(os.path.join(HIST, m[1])):
            with open(os.path.join(HIST, m[1]), "rb") as f: return self.out(200, f.read())
        if path in PAGES:
            with open(os.path.join(ROOT, "index.html" if path == "/" else path[1:]), "rb") as f: return self.out(200, f.read(), PAGES[path])
        self.out(404, {"error": "not found"})
    def do_PUT(self):
        if self.path != "/api/progress": self.close_connection = True; return self.out(404, {"error": "not found"})
        if not self.guard((SELF,)): return
        raw = self.body()
        if raw is None: return
        try: j = json.loads(raw); assert valid(j["state"])
        except Exception: return self.out(400, {"error": "not a progress file"})
        with LOCK:
            rev = read()[1]
            if j.get("rev") != rev: return self.out(409, {"rev": rev})
            rev = write(j["state"])
        self.out(200, {"rev": rev, "answers": answers(j["state"])})
    def do_POST(self):
        if self.path != "/import": self.close_connection = True; return self.out(404, {"error": "not found"})
        if not self.guard((None, "null", "file://", SELF)): return
        raw = self.body()
        if raw is None: return
        try:
            state = json.loads(urllib.parse.parse_qs(raw.decode(), max_num_fields=3)["state"][0]); assert valid(state)
        except Exception: return self.out(400, b"These answers could not be read. Use Settings, Export progress instead.", "text/plain; charset=utf-8")
        name = time.strftime("received-%Y-%m-%d-%H%M%S") + f"-{os.urandom(3).hex()}.json"
        with LOCK: keep(name, json.dumps(state, ensure_ascii=False).encode())
        self.out(303, b"", "text/plain", [("Location", f"/?received={name}")])  # a reload is then a plain page load

def ping():
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(SELF + "/api/ping", timeout=2) as r: return json.load(r).get("root")
    except Exception: return None

if __name__ == "__main__":
    if "--start" in sys.argv:                               # used by the launcher: start in the background unless it already runs
        if ping() is None:
            os.makedirs(DATA, exist_ok=True)
            with open(os.path.join(DATA, "server.log"), "ab") as log:
                subprocess.Popen([sys.executable, os.path.abspath(__file__)], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, cwd=ROOT)
            for _ in range(40):
                time.sleep(0.1)
                if ping(): break
        if ping() != ROOT: sys.exit(f"The app could not start on {SELF}. See progress/server.log.")
        print(SELF + "/")
    else:
        os.makedirs(DATA, exist_ok=True)
        ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
