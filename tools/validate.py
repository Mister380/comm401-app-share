#!/usr/bin/env python3
"""Validate every content file in src/content/. Prints OK or the list of problems, exit 1 on any problem.
Usage: python3 tools/validate.py [file ...]   (no args = all files)"""
import json, os, re, subprocess, sys, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AREAS = set("FEIVPR")
TYPES = {"mcq", "num", "short", "explain"}
errs = []

def need(cond, where, msg):
    if not cond:
        errs.append(f"{where}: {msg}")

def grounded(obj, where):
    src = (obj.get("source") or "").strip()
    need(src or obj.get("inferred") is True, where, "needs a source or inferred:true")
    if src and not obj.get("inferred"):
        need(re.search(r"\bp\.?\s*\d", src) or src.endswith(".md") or "Announcement" in src or ".md" in src,
             where, f"source has no page: {src!r}")

def check_concepts(c, where):
    need(isinstance(c, list) and 2 <= len(c) <= 8, where, "concepts: 2-8 entries")
    for k in c or []:
        need(k.get("label") and isinstance(k.get("any"), list) and k["any"], where, f"bad concept {k}")

def check_rubric(r, pts, where):
    need(isinstance(r, list) and r, where, "rubric missing")
    if r and pts is not None:
        s = sum(x.get("pts", 0) for x in r)
        need(abs(s - pts) < 1e-9, where, f"rubric sums to {s}, points {pts}")

def js_eval(expr):
    r = subprocess.run(["node", "-e", f"process.stdout.write(String(({expr})))"], capture_output=True, text=True)
    if r.returncode:
        return None
    try:
        return float(r.stdout)
    except ValueError:
        return None

files = sys.argv[1:] or sorted(glob.glob(os.path.join(ROOT, "src", "content", "*.json")))
ids, lesson_ids, item_lessons = {}, set(), []
for f in files:
    name = os.path.basename(f)
    try:
        d = json.load(open(f, encoding="utf8"))
    except Exception as e:
        errs.append(f"{name}: not valid JSON: {e}"); continue
    for L in d.get("lessons", []):
        w = f"{name}:lesson:{L.get('id')}"
        need(L.get("id") and L["id"] not in ids, w, "missing or duplicate id"); ids[L.get("id")] = w; lesson_ids.add(L.get("id"))
        for k in ("title", "lecture", "summary", "explain", "useWhen", "trap"):
            need(L.get(k), w, f"missing {k}")
        need(set(L.get("areas", [])) <= AREAS and L.get("areas"), w, "areas must be from F E I V P R")
        need(isinstance(L.get("explain"), list) and 1 <= len(L["explain"]) <= 6, w, "explain: 1-6 chunks")
        grounded(L, w)
        for e in L.get("emphasis", []):
            need(e.get("text") and e.get("source"), w, "emphasis needs text and source")
    for it in d.get("items", []):
        w = f"{name}:item:{it.get('id')}"
        need(it.get("id") and it["id"] not in ids, w, "missing or duplicate id"); ids[it.get("id")] = w
        need(it.get("type") in TYPES, w, f"type {it.get('type')}")
        need(it.get("area") in AREAS, w, "area")
        need(it.get("stem"), w, "stem")
        item_lessons.append((w, it.get("lesson")))
        grounded(it, w)
        t = it.get("type")
        if t == "mcq":
            ch = it.get("choices", [])
            need(2 <= len(ch) <= 5, w, "choices 2-5")
            need(isinstance(it.get("answer"), int) and 0 <= it["answer"] < len(ch), w, "answer index")
            need(len(it.get("feedback", [])) == len(ch), w, "feedback per choice")
            need(len(it.get("cause", [])) == len(ch), w, "cause per choice")
        elif t == "num":
            need(isinstance(it.get("answer"), (int, float)), w, "numeric answer")
            need(it.get("solution"), w, "solution steps")
            if it.get("calc"):
                v = js_eval(it["calc"])
                need(v is not None and abs(v - it["answer"]) <= max(it.get("tol", 0), 1e-6) + 1e-9, w,
                     f"calc gives {v}, answer {it.get('answer')}")
        else:
            check_concepts(it.get("concepts"), w)
            need(it.get("model"), w, "model answer")
            check_rubric(it.get("rubric"), it.get("points") if t == "short" else None, w)
            need(it.get("fullMark"), w, "fullMark")
    for m in d.get("mocks", []):
        mw = f"{name}:mock:{m.get('id')}"
        total = 0
        practice = m.get("practice") is True  # day-session cases: 1-3 cases, no 100-point total
        need(1 <= len(m.get("cases", [])) <= 3 if practice else len(m.get("cases", [])) == 3, mw, "3 cases")
        for c in m.get("cases", []):
            cw = f"{mw}:{c.get('id')}"
            need(c.get("kind") in ("fictional", "real", "capsim"), cw, "kind")
            need(c.get("text"), cw, "text")
            grounded(c, cw)
            need(len(c.get("questions", [])) == 3, cw, "3 questions")
            for q in c.get("questions", []):
                qw = f"{cw}:{q.get('id')}"
                need(10 <= q.get("points", 0) <= 14, qw, "points 10-14")
                total += q.get("points", 0)
                need(q.get("area") in AREAS, qw, "area")
                check_concepts(q.get("concepts"), qw)
                need(q.get("model"), qw, "model")
                check_rubric(q.get("rubric"), q.get("points"), qw)
                need(q.get("fullMark"), qw, "fullMark")
        need(practice or total == 100, mw, f"points total {total}, must be 100")

if not sys.argv[1:]:
    for w, l in item_lessons:
        need(l in lesson_ids, w, f"lesson {l!r} not found")

if errs:
    print(f"{len(errs)} problem(s):"); print("\n".join(errs[:200])); sys.exit(1)
print(f"OK: {len(files)} file(s), {len(ids)} ids")
