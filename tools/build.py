#!/usr/bin/env python3
"""Build the app: merge src/content/*.json, validate (fails on any item without a source or inferred flag),
write index.html (one self-contained file), sw.js and manifest.webmanifest in the app folder.
Usage: python3 tools/build.py"""
import glob, hashlib, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, "src", "content")
B = os.path.join(ROOT, "build"); os.makedirs(B, exist_ok=True)

def load(name):
    p = os.path.join(C, name)
    return json.load(open(p, encoding="utf8")) if os.path.exists(p) else None

core = load("core.json")
data = {k: core[k] for k in ("exam", "areas", "emphasis", "strategy", "practiceSources", "gaps")}
data["lessons"], data["items"] = [], []
packs = ["core.json"] + sorted(os.path.basename(p) for p in glob.glob(os.path.join(C, "pack-*.json")))
for name in packs:
    d = load(name)
    data["lessons"] += d.get("lessons", []); data["items"] += d.get("items", [])

# mocks: shells + cases from mocks-core.json and mock-capsim.json
mc = load("mocks-core.json"); cap = load("mock-capsim.json") or {"capsimCases": []}
pc = load("practice-cases.json") or {"cases": []}  # unseen cases for the day sessions (shells marked practice)
cases = {c["id"]: c for c in mc["cases"] + cap.get("capsimCases", []) + pc.get("cases", [])}
data["mocks"], missing = [], []
for sh in mc["mockShells"]:
    cs = [cases[i] for i in sh["order"] if i in cases]
    if len(cs) == len(sh["order"]):
        data["mocks"].append(dict({"id": sh["id"], "title": sh["title"], "cases": cs}, **({"practice": True} if sh.get("practice") else {})))
    else:
        missing.append(sh["id"])
data["flips"] = pc.get("flips", [])  # Wednesday: mock B questions with one fact changed
json.dump({"mocks": data["mocks"]}, open(os.path.join(B, "mocks.json"), "w"), indent=1, ensure_ascii=False)

# validate everything
v = os.path.join(ROOT, "tools", "validate.py")
r1 = subprocess.run([sys.executable, v], capture_output=True, text=True)
r2 = subprocess.run([sys.executable, v, os.path.join(B, "mocks.json")], capture_output=True, text=True)
print("content:", r1.stdout.strip()); print("mocks:", r2.stdout.strip())
if r1.returncode or r2.returncode:
    sys.exit("BUILD FAILED: fix the problems above")
if missing:
    print("WARNING: mocks skipped (cases missing):", missing)

# lessons must be ordered: core playbook lessons last inside each area? keep pack order
css = open(os.path.join(ROOT, "src", "style.css"), encoding="utf8").read()
js = open(os.path.join(ROOT, "src", "app.js"), encoding="utf8").read()
blob = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
ver = hashlib.sha1((blob + js + css).encode()).hexdigest()[:10]
html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2456c7"><meta name="apple-mobile-web-app-capable" content="yes">
<link rel="manifest" href="manifest.webmanifest">
<title>COMM 401 Final</title><style>{css}</style></head>
<body><header><div class="bar"><div class="brand">COMM 401 <small>final exam</small></div><nav></nav></div></header>
<main></main>
<script>window.DATA={blob};window.BUILD="{ver}";</script>
<script>{js}</script>
</body></html>"""
open(os.path.join(ROOT, "index.html"), "w", encoding="utf8").write(html)
open(os.path.join(ROOT, "sw.js"), "w").write(f"""const C="c401-{ver}";
self.addEventListener("install",e=>{{e.waitUntil(caches.open(C).then(c=>c.addAll(["./","index.html","manifest.webmanifest"])).then(()=>self.skipWaiting()))}});
self.addEventListener("activate",e=>{{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))}});
self.addEventListener("fetch",e=>{{e.respondWith(caches.match(e.request,{{ignoreSearch:true}}).then(r=>r||fetch(e.request)))}});
""")
json.dump({"name": "COMM 401 Final", "short_name": "COMM 401", "start_url": "index.html", "display": "standalone",
           "background_color": "#f6f7f9", "theme_color": "#2456c7",
           "icons": [{"src": "icon.svg", "sizes": "any", "type": "image/svg+xml"}]},
          open(os.path.join(ROOT, "manifest.webmanifest"), "w"), indent=1)
open(os.path.join(ROOT, "icon.svg"), "w").write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2456c7"/><text x="32" y="41" font-size="22" text-anchor="middle" fill="#fff" font-family="Helvetica" font-weight="700">401</text></svg>')
n = {t: sum(1 for i in data["items"] if i["type"] == t) for t in ("mcq", "num", "short", "explain")}
print(f"BUILT index.html ({len(html)//1024} KB) v{ver}: {len(data['lessons'])} lessons, {len(data['items'])} items {n}, {len(data['mocks'])} mocks")
