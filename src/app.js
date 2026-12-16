/* COMM 401 final-exam app. Data comes from window.DATA (built by tools/build.py). Progress lives in localStorage. */
(function () {
"use strict";
const D = window.DATA;
const KEY = "c401-final-v1";
const AREA = Object.fromEntries(D.areas.map(a => [a.id, a]));
const LES = Object.fromEntries(D.lessons.map(l => [l.id, l]));
const ITEM = Object.fromEntries(D.items.map(i => [i.id, i]));
const CAUSES = { concept: "Concept (I didn't know or mixed up the idea)", misread: "Misread (I read the question or a number wrong)", calculation: "Calculation (right method, wrong arithmetic)", time: "Time (I rushed or ran out)" };
const CONF = [["1", "Guess"], ["2", "Unsure"], ["3", "Sure"]];
const MOCKQ = D.mocks.flatMap(m => m.cases.flatMap(c => c.questions));
const INTERVALS_H = [0.15, 20, 44, 72, 120]; // Leitner box → hours until due (compressed: 8 days to the exam)

/* ---------- store ---------- */
function blank() {
  return { v: 1, settings: { examDate: D.exam.date, examTime: D.exam.time, writeMin: D.exam.minutes, dayMin: 90 },
    items: {}, lessons: {}, mistakes: [], mocks: [], diag: null, time: {}, session: null, mockRun: null };
}
let S;
function parseState(txt) { const s = Object.assign(blank(), JSON.parse(txt || "{}")); s.settings = Object.assign(blank().settings, s.settings || {}); s.u = s.u || {}; s.gone = s.gone || {}; return s; }
let lastTxt = null;
try { lastTxt = localStorage.getItem(KEY); S = parseState(lastTxt); } catch (e) { S = parseState("{}"); }

/* ---------- merge: no copy of the progress ever replaces another one whole ----------
   The state is seen as small units (one item, one mistake, one mock run, one lesson, one field). Each unit carries the time
   it last changed (S.u); S.gone marks answers removed on purpose (a re-marked answer). Two copies (another tab, the progress
   file, an export) are merged unit by unit: the newest unit wins, and the answers of an item are joined. */
const DICTS = ["items", "lessons", "time", "sets", "ipred", "errlog", "flipAns"];
const LISTS = { mistakes: m => m.id + "|" + m.t, mocks: m => m.id + "|" + m.started };
const canon = v => Array.isArray(v) ? "[" + v.map(canon).join() + "]" : v && typeof v === "object" ? "{" + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join() + "}" : JSON.stringify(v === undefined ? null : v);
const isEmpty = (f, v) => v == null || (f === "items" ? !v.hist.length : typeof v === "object" && !Object.keys(v).length);
function unitMap(s) { // unit key -> value; empty or default values are left out
  const out = new Map(), def = blank();
  for (const f of Object.keys(s)) {
    if (f === "v" || f === "u" || f === "gone") continue;
    const v = s[f];
    if (DICTS.includes(f)) { for (const k of Object.keys(v || {})) if (!isEmpty(f, v[k])) out.set(f + "/" + k, v[k]); }
    else if (LISTS[f]) { for (const m of v || []) out.set(f + "/" + LISTS[f](m), m); }
    else if (!isEmpty(f, v) && canon(v) !== canon(def[f])) out.set(f, v);
  }
  return out;
}
const textMap = s => { const t = new Map(); unitMap(s).forEach((v, k) => t.set(k, canon(v))); return t; };
function ownTime(k, v) { // the time a unit carries itself, for copies written before S.u existed
  if (!v || typeof v !== "object") return 0;
  if (k.startsWith("items/")) return v.hist.reduce((a, h) => Math.max(a, h.t || 0), 0);
  return Math.max(0, ...["t", "opened", "started", "ended", "gradedAt"].map(x => +v[x] || 0));
}
let base = textMap(S); // what this tab last read or wrote
function stampOwn() { // mark what this tab changed since then
  const cur = textMap(S); let n = 0; const t = Date.now();
  new Set([...cur.keys(), ...base.keys()]).forEach(k => {
    if (cur.get(k) === base.get(k)) return;
    n++; S.u[k] = Math.max(t, (S.u[k] || 0) + 1);
    if (k.startsWith("items/") && base.has(k)) {
      const id = k.slice(6), have = new Set(((S.items[id] || {}).hist || []).map(h => h.t));
      JSON.parse(base.get(k)).hist.forEach(h => { if (!have.has(h.t)) S.gone[id + "|" + h.t] = t; });
    }
  });
  base = cur; return n;
}
function setUnit(k, v) { // in place, so a page that holds a reference keeps the live object
  const i = k.indexOf("/"), f = i < 0 ? k : k.slice(0, i), id = k.slice(i + 1);
  if (i < 0) { S[f] = v === undefined ? (f in blank() ? blank()[f] : null) : v; return; }
  if (LISTS[f]) { const a = S[f], j = a.findIndex(m => LISTS[f](m) === id); if (v === undefined) { if (j >= 0) a.splice(j, 1); } else if (j >= 0) Object.assign(a[j], v); else a.push(v); return; }
  S[f] = S[f] || {};
  if (v === undefined) delete S[f][id]; else if (f === "items" && S[f][id]) Object.assign(S[f][id], v); else S[f][id] = v;
}
const gone = (g, id, t) => (g[id + "|" + t] || 0) > 0; // negative = brought back by an import
function mergeIn(o, restore) { // merge another copy into S; returns true when S changed
  stampOwn();
  const A = unitMap(S), B = unitMap(o), before = base;
  if (restore) B.forEach((v, k) => { // an import brings back what a reset removed
    if (A.has(k) || k === "session" || k === "mockRun" || (k.startsWith("mistakes/") && A.has("items/" + v.id))) return;
    const t = Date.now(); if (S.u[k]) S.u[k] = 0, o.u[k] = t;
    if (k.startsWith("items/")) v.hist.forEach(h => { const g = k.slice(6) + "|" + h.t; if (S.gone[g] > 0) S.gone[g] = -t; });
  });
  Object.keys(o.gone).forEach(k => { if (Math.abs(o.gone[k]) > Math.abs(S.gone[k] || 0)) S.gone[k] = o.gone[k]; });
  new Set([...A.keys(), ...B.keys()]).forEach(k => {
    const a = A.get(k), b = B.get(k), ta = Math.max(S.u[k] || 0, ownTime(k, a)), tb = Math.max(o.u[k] || 0, ownTime(k, b));
    const ca = a === undefined ? "" : canon(a), cb = b === undefined ? "" : canon(b);
    let win = ta !== tb ? (ta > tb ? a : b) : ca >= cb ? a : b;
    if (k.startsWith("time/") && a !== undefined && b !== undefined) win = Math.max(a, b);
    if (k.startsWith("items/") && win !== undefined) {
      const id = k.slice(6), lose = win === a ? b : a, h = new Map();
      [...(lose ? lose.hist : []), ...win.hist].forEach(x => { if (!gone(S.gone, id, x.t)) h.set(x.t, x); });
      let hist = [...h.values()].sort((x, y) => x.t - y.t);
      if (lose && cb !== ca) hist = hist.filter((x, i) => !x.unmarked || !hist.slice(i + 1).some(y => !y.unmarked)); // pending answer already marked elsewhere
      win = Object.assign({}, win, { hist });
    }
    if ((win === undefined ? "" : canon(win)) !== ca) setUnit(k, win);
  });
  Object.keys(o.u).forEach(k => { if (o.u[k] > (S.u[k] || 0)) S.u[k] = o.u[k]; });
  S.mistakes.sort((x, y) => x.t - y.t); S.mocks.sort((x, y) => x.started - y.started);
  if (S.mockRun && S.mocks.some(m => m.id === S.mockRun.id && m.started === S.mockRun.started)) S.mockRun = null; // already submitted
  base = textMap(S);
  return !sameMap(base, before);
}
const sameMap = (x, y) => x.size === y.size && [...x].every(([k, v]) => y.get(k) === v);
const answerCount = s => Object.values(s.items).reduce((a, r) => a + r.hist.length, 0);
function answersByDay(s) { const d = {}; Object.values(s.items).forEach(r => r.hist.forEach(h => { const k = localISO(new Date(h.t)); d[k] = (d[k] || 0) + 1; })); return Object.entries(d).sort(); }
const dayLine = s => answersByDay(s).map(([d, n]) => `${new Date(d + "T12:00").toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" })}: ${n}`).join(" · ") || "none";

/* ---------- saving ----------
   1. Every answer goes to this browser at once (save); typing within 0.4 s (saveSoon); again when the page is hidden or closed.
   2. When the app is opened with "Open COMM 401.command", each save also goes to progress/progress.json in the app folder.
   Each write is checked. The header says where the last save went, or says in red that it failed. */
let saveOK = null, lastSave = 0, draftTimer = null;
function save() {
  clearTimeout(draftTimer); draftTimer = null;
  stampOwn();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw && raw !== lastTxt) mergeIn(parseState(raw)); // another tab wrote since: join, never overwrite
    const txt = JSON.stringify(S);
    localStorage.setItem(KEY, txt); saveOK = localStorage.getItem(KEY) === txt; lastTxt = txt;
  } catch (e) { saveOK = false; }
  lastSave = Date.now(); showSaveState(); File401.push();
  if (!saveOK && !File401.on && !save.warned) { save.warned = true; toast("Progress is NOT being saved in this browser (private window or storage blocked). Use Settings → Export."); }
}
function saveSoon() { clearTimeout(draftTimer); draftTimer = setTimeout(save, 400); }
function flush() { if (draftTimer || !sameMap(textMap(S), base)) save(); } // only this tab's own changes, never an old copy
function takeStored() { // another tab wrote: join its answers with ours; write back only when the stored copy lacks something
  try {
    const raw = localStorage.getItem(KEY); if (!raw || raw === lastTxt) return;
    const o = parseState(raw); mergeIn(o); lastTxt = raw;
    if (!sameMap(textMap(o), base)) save(); else File401.push();
  } catch (e) { /* keep ours */ }
}
const File401 = { // the progress file, through tools/serve.py; off on file:// and on any other host
  on: false, ok: null, rev: null, n: 0, at: 0, busy: false, dirty: false,
  async pull() {
    const r = await fetch("/api/progress", { cache: "no-store" });
    if (r.status === 404) return false;
    if (!r.ok) throw new Error("read " + r.status);
    const j = await r.json(); this.on = true; this.rev = j.rev; this.ok = true; this.n = j.answers;
    if (j.state) mergeIn(parseState(JSON.stringify(j.state)));
    return true;
  },
  async start() {
    if (!/^http:$/.test(location.protocol) || location.hostname !== "127.0.0.1") return;
    try { if (await this.pull()) save(); } catch (e) { this.on = true; this.ok = false; this.later(); showSaveState(); }
  },
  later() { clearTimeout(this.timer); this.timer = setTimeout(() => this.push(), 3000); },
  async push() {
    if (!this.on) return;
    this.dirty = true; if (this.busy) return; this.busy = true;
    try {
      if (this.rev === null) await this.pull(); // never write before the file was read
      while (this.dirty) {
        this.dirty = false;
        const body = JSON.stringify({ rev: this.rev, state: S });
        const r = await fetch("/api/progress", { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000 });
        if (r.status === 409) { await this.pull(); try { lastTxt = JSON.stringify(S); localStorage.setItem(KEY, lastTxt); } catch (e) { /* the file has it */ } this.dirty = true; continue; }
        if (!r.ok) throw new Error("write " + r.status);
        const j = await r.json(); this.rev = j.rev; this.n = j.answers; this.ok = true; this.at = Date.now();
      }
    } catch (e) { this.ok = false; this.later(); }
    this.busy = false; showSaveState();
  }
};
function showSaveState() {
  let el = document.getElementById("savestate");
  if (!el) { const b = document.querySelector(".brand"); if (!b) return; b.insertAdjacentHTML("beforeend", ' <small id="savestate"></small>'); el = document.getElementById("savestate"); }
  const hm = t => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); let bad = false;
  if (File401.on) { bad = File401.ok === false; el.textContent = bad ? "· NOT saved to the file" : File401.at ? `· saved ${hm(File401.at)} to file (${File401.n} answers)` : ""; }
  else { bad = saveOK === false; el.textContent = bad ? "· NOT saving" : saveOK ? "· saved " + hm(lastSave) : ""; }
  el.style.color = bad ? "#c0392b" : "";
  let w = document.getElementById("savewarn"); const need = File401.on && bad;
  if (need && !w) { w = document.createElement("div"); w.id = "savewarn"; w.style.cssText = "position:fixed;left:0;right:0;bottom:0;background:#c0392b;color:#fff;padding:8px 16px;text-align:center;z-index:98;pointer-events:none"; w.textContent = "Not saved to the file. Keep this tab open and double-click “Open COMM 401” in the app folder: your answers are then written."; document.body.appendChild(w); }
  if (!need && w) w.remove();
}
window.addEventListener("pagehide", flush);
window.addEventListener("freeze", flush);
window.addEventListener("pageshow", takeStored);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); else takeStored(); });
window.addEventListener("storage", e => { if (e.key === KEY) takeStored(); });
const now = () => Date.now();
const localISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => localISO(new Date());
function addTime(ms) { const d = today(); S.time[d] = (S.time[d] || 0) + Math.min(ms, 5 * 60e3); }

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const para = s => esc(s).split(/\n\s*\n/).map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
const pct = x => Math.round(100 * x) + "%";
function toast(msg) { const t = document.createElement("div"); t.textContent = msg; t.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#222;color:#fff;padding:10px 16px;border-radius:10px;z-index:99"; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
// fixed choice order per item id (FNV-1a seed + mulberry32), so the right answer is spread across A-D
function choiceOrder(id, n) { let x = 2166136261; for (const ch of id) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } const r = () => { x = x + 0x6D2B79F5 | 0; let t = Math.imul(x ^ x >>> 15, 1 | x); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function shuffle(a, seed) { a = a.slice(); let s = seed || 7; for (let i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor(s / 233280 * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function srcLine(o) { return ""; } // source pointers hidden (2026-12-13): they do not help on the exam; data keeps them
function examStart() { return new Date(`${S.settings.examDate}T${S.settings.examTime || "19:00"}:00`); }
function hoursToExam() { return (examStart() - new Date()) / 36e5; }
function final48() { const h = hoursToExam(); return h <= 48 && h > -3; }

/* ---------- mastery ---------- */
function rec(id) { return S.items[id] || (S.items[id] = { box: 0, due: 0, hist: [] }); }
// a written answer saved before it is marked ("unmarked") is pending: it counts nowhere until a rubric tick marks it
const marked = r => r ? r.hist.filter(h => !h.unmarked) : [];
function itemScore(id) { const r = S.items[id]; const hs = marked(r); if (!hs.length) return null; let w = 0, s = 0; hs.slice(-4).forEach((h, k, arr) => { const wt = 1 + k / arr.length; w += wt; s += wt * h.s; }); return s / w; }
function mastery(pred, area) {
  let num = 1, den = 2, n = 0; // prior 0.5 worth 2 attempts
  for (const it of D.items) { if (!pred(it)) continue; const sc = itemScore(it.id); if (sc == null) continue; const wt = it.type === "short" ? 2 : 1; num += sc * wt; den += wt; n++; }
  if (area) { for (const q of MOCKQ) { if (q.area !== area) continue; const r = S.items["mock:" + q.id]; if (!r || !r.hist.length) continue; num += r.hist[r.hist.length - 1].s * 3; den += 3; n++; } }
  return { m: num / den, n };
}
const areaM = a => mastery(it => it.area === a, a);
const lessonM = l => mastery(it => it.lesson === l);
function priority(a) { const { m, n } = areaM(a); return AREA[a].points * (1 - m) * (n < 3 ? 1.15 : 1); }
function rankedAreas() { return D.areas.map(a => a.id).sort((x, y) => priority(y) - priority(x)); }

// record() writes one answer and saves at once. It returns a receipt so a later mark (rubric ticks, the
// "why did you miss it" picker) replaces that same answer instead of adding a second one. Receipts point at
// entries by id + timestamp, so they still work after another tab refreshed S.
let lastT = 0;
function record(id, s, conf, extra) {
  const r = rec(id); const it = ITEM[id];
  const t = Math.max(now(), lastT + 1); lastT = t;
  const prev = { box: r.box, due: r.due };
  r.hist.push(Object.assign({ t, s, c: conf ? +conf : null }, extra || {}));
  if (extra && extra.unmarked) { save(); return { id, t, conf, prev, resolved: [] }; }
  if (s >= 0.7) { r.box = Math.min(r.box + 1, INTERVALS_H.length - 1); } else { r.box = 0; }
  r.due = t + INTERVALS_H[r.box] * 36e5;
  let resolved = [];
  if (s < 0.7) {
    S.mistakes.push({ id, t, cause: (extra && extra.cause) || "concept", conf: conf ? +conf : null, area: it.area, resolved: false });
  } else {
    resolved = S.mistakes.filter(m => m.id === id && !m.resolved && t - m.t > 30 * 60e3);
    resolved.forEach(m => m.resolved = true);
  }
  save();
  return { id, t, conf, prev, resolved: resolved.map(m => m.t) };
}
function unrecord(x) {
  const r = rec(x.id); const k = r.hist.findIndex(h => h.t === x.t); const old = k >= 0 ? r.hist.splice(k, 1)[0] : {};
  const j = S.mistakes.findIndex(m => m.id === x.id && m.t === x.t); if (j >= 0) S.mistakes.splice(j, 1);
  S.mistakes.forEach(m => { if (m.id === x.id && x.resolved.includes(m.t)) m.resolved = false; });
  r.box = x.prev.box; r.due = x.prev.due;
  return old;
}
function rerecord(x, s, extra) { const old = unrecord(x); delete old.t; delete old.s; delete old.c; return record(x.id, s, x.conf, Object.assign(old, extra || {})); }
function setCause(x, cause) {
  const r = rec(x.id); const h = r.hist.find(h => h.t === x.t); if (h) h.cause = cause;
  const m = S.mistakes.find(m => m.id === x.id && m.t === x.t); if (m) m.cause = cause;
  save();
}

/* ---------- scheduler: spaced + interleaved + priority ---------- */
function pickSession(n, opts) {
  opts = opts || {};
  const t = now(); const seen = id => S.items[id] && S.items[id].hist.length;
  let pool = D.items.filter(it => !opts.area || it.area === opts.area).filter(it => !opts.areas || opts.areas.includes(it.area)).filter(it => !opts.lesson || it.lesson === opts.lesson).filter(it => !opts.lessons || opts.lessons.includes(it.lesson));
  if (opts.lessons) pool = pool.filter(it => it.type !== "explain");
  if (opts.types) pool = pool.filter(it => opts.types.includes(it.type));
  if (opts.only) pool = pool.filter(opts.only);
  if (final48()) pool = pool.filter(it => seen(it.id) && ((itemScore(it.id) || 0) < 0.75 || S.mistakes.some(m => m.id === it.id && !m.resolved)));
  const due = pool.filter(it => seen(it.id) && S.items[it.id].due <= t);
  const mist = pool.filter(it => S.mistakes.some(m => m.id === it.id && !m.resolved) && !due.includes(it));
  const fresh = pool.filter(it => !seen(it.id));
  const areaRank = rankedAreas();
  fresh.sort((x, y) => areaRank.indexOf(x.area) - areaRank.indexOf(y.area) || (x.level || 2) - (y.level || 2));
  const picked = [];
  const take = arr => { for (const it of arr) { if (picked.length >= n) break; if (!picked.includes(it)) picked.push(it); } };
  take(due); take(mist);
  // fresh: draw round-robin across the top areas (interleaving), weighted to priority
  const byArea = {}; fresh.forEach(it => (byArea[it.area] = byArea[it.area] || []).push(it));
  const order = areaRank.filter(a => byArea[a]);
  let k = 0; while (picked.length < n && order.some(a => byArea[a].length)) { const a = order[k % Math.min(order.length, 3 + Math.floor(k / 6))]; if (byArea[a] && byArea[a].length) picked.push(byArea[a].shift()); k++; if (k > 500) break; }
  if (picked.length < n) take(pool.filter(it => seen(it.id)).sort((x, y) => (itemScore(x.id) || 0) - (itemScore(y.id) || 0)));
  return interleave(picked.slice(0, n));
}
function interleave(list) {
  const out = []; const rest = list.slice();
  while (rest.length) { const last = out[out.length - 1]; let i = rest.findIndex(it => !last || (it.lesson !== last.lesson && it.area !== last.area)); if (i < 0) i = rest.findIndex(it => !last || it.lesson !== last.lesson); if (i < 0) i = 0; out.push(rest.splice(i, 1)[0]); }
  return out;
}

/* ---------- router ---------- */
const NAV = [["home", "Today"], ["diag", "Diagnostic"], ["learn", "Lessons"], ["practice", "Practice"], ["mock", "Mock exam"], ["dash", "Dashboard"], ["mistakes", "Mistakes"], ["errors", "Error log"], ["calib", "Calibration"], ["plan", "Plan"], ["strategy", "Exam strategy"], ["emphasis", "Prof emphasis"], ["map", "Topic map"], ["settings", "Settings"]];
function nav() { const cur = (location.hash.slice(1).split("/")[0]) || "home"; $("nav").innerHTML = NAV.map(([k, v]) => `<a href="#${k}" class="${k === cur ? "on" : ""}" data-nav="${k}">${v}</a>`).join(""); const on = $("nav a.on"); if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "center" }); }
const VIEWS = {};
function route() { const [v, ...args] = location.hash.slice(1).split("/"); nav(); const f = VIEWS[v || "home"] || VIEWS.home; $("main").innerHTML = ""; f(...args.map(decodeURIComponent)); window.scrollTo(0, 0); }
window.addEventListener("hashchange", route);
function go(h) { if (location.hash === "#" + h) route(); else location.hash = h; }
function view(html) { $("main").innerHTML = html; }

/* ---------- Today ---------- */
VIEWS.home = () => {
  const h = hoursToExam(); const days = Math.max(0, Math.ceil(h / 24));
  const ra = rankedAreas();
  const dueN = D.items.filter(it => S.items[it.id] && S.items[it.id].hist.length && S.items[it.id].due <= now()).length;
  const openMist = new Set(S.mistakes.filter(m => !m.resolved).map(m => m.id)).size;
  const plan = planDays().find(p => p.date === today());
  setTimeout(() => { const r = $("#resume"); if (r) r.onclick = playSession; const d = $("#discard"); if (d) d.onclick = () => { if (S.session && S.session.kind === "diag") DONE.diag(S.session.results); S.session = null; save(); route(); }; }, 0);
  view(`
  <h1>COMM 401 final <span class="mute small">${esc(S.settings.examDate)}, ${esc(S.settings.examTime)} · ${days} day${days === 1 ? "" : "s"} left</span></h1>
  ${final48() ? `<div class="banner">Final 48 hours: light review of weak spots only. No new lessons. Sleep counts more than one more hour.</div>` : ""}
  ${!S.diag && !plan ? `<div class="card"><h2>Start here: the diagnostic (about 15 minutes)</h2><p>It finds your weak, high-weight topics first, so every hour after goes where it moves the grade most.</p><a class="btn p" href="#diag" data-go="diag">Start the diagnostic</a></div>` : ""}
  ${S.session ? `<div class="card"><h2>Unfinished: ${esc(S.session.title)}</h2><p>${S.session.i} of ${S.session.ids.length} answered and saved.</p><div class="row"><button class="btn p" id="resume">Resume</button><button class="btn" id="discard">Close it</button></div></div>` : ""}
  ${S.mockRun && S.mockRun.ended == null ? `<div class="card"><h2>Mock in progress: ${esc(S.mockRun.label || mockById(S.mockRun.id).title)}</h2><p class="small mute">Your answers are saved. The timer kept running.</p><a class="btn p" href="#mock">Back to it</a></div>` : ""}
  <div class="card"><h2>Today${plan ? ` · ${esc(plan.title)} <span class="small mute">${plan.when}</span>` : ""}</h2>${plan ? `<ol class="plan">${plan.tasks.map(t => `<li>${t}</li>`).join("")}</ol>` : `<p class="mute">Today is not in the 13-19 Dec plan. See <a href="#plan">Plan</a>.</p>`}
   ${plan ? `</div>` : `<div class="row"><a class="btn p" href="#practice" data-go="practice">Practice session (10 items)</a>${dueN ? `<span class="tag">${dueN} due for review</span>` : ""}${openMist ? `<a class="btn s" href="#mistakes">${openMist} open mistakes</a>` : ""}</div></div>
  <div class="card"><h2>Where your next hour goes</h2><p class="mute small">Ranked by grade impact = the area's expected exam points × what you don't master yet. Expected points are inferred (see Topic map).</p>
   <table><tr><th>Area</th><th>Exp. pts</th><th>Mastery</th><th></th></tr>${ra.map((a, i) => { const { m, n } = areaM(a); return `<tr><td>${i + 1}. ${esc(AREA[a].name)}</td><td>${AREA[a].points}</td><td style="min-width:120px"><div class="meter"><i style="width:${pct(m)}"></i></div><span class="small mute">${n ? pct(m) : "not tested"}</span></td><td><a class="btn s" href="#practice/${a}">Practice</a></td></tr>`; }).join("")}</table></div>`}`);
};

/* ---------- item player (shared by diagnostic, practice, lesson checks) ---------- */
// A session lives in S.session ({kind, title, ids, i, results, lesson, draft}). Each answer is recorded and saved
// the moment it is given (not on "Next"), and the session position is saved with it, so a closed app resumes.
const DONE = {}; // kind -> what to show when the session ends: f(results, session)
function startSession(kind, list, extra) {
  if (!list.length) return toast("No items to practise here yet.");
  S.session = Object.assign({ kind, title: "Practice", ids: list.map(it => it.id), i: 0, results: [], started: now() }, extra || {});
  save(); playSession();
}
function playSession() {
  const ss = S.session; if (!ss) return go("home");
  const list = ss.ids.map(id => ITEM[id]).filter(Boolean);
  playItems(list, { title: ss.title, start: ss.i, done: () => { const s = S.session || ss; S.session = null; save(); (DONE[s.kind] || endPractice)(s.results || [], s); } });
}
function playItems(list, opts) {
  let i = opts.start || 0;
  const started = S.session && S.session.started;
  const sess = () => (S.session && S.session.started === started ? S.session : null);
  const host = opts.host || "main";
  function show() {
    if (i >= list.length) return opts.done();
    const it = list[i]; const t0 = now(); let conf = null; let receipt = null; let rk = -1;
    window.__cur = it;
    const head = `<div class="row small mute"><span>${opts.title || "Practice"} · ${i + 1} / ${list.length}</span><span class="grow"></span><span class="tag">${esc(AREA[it.area].short)}</span>${LES[it.lesson] ? `<span class="tag">${esc(LES[it.lesson].title.split(":")[0])}</span>` : ""}</div>`;
    const confHtml = `<div class="card noprint" id="confbox"><b>How sure are you, before you answer?</b><div class="conf">${CONF.map(([v, l]) => `<button class="btn" data-conf="${v}">${l}</button>`).join("")}</div></div>`;
    const h = $(host);
    const draft = (sess() && sess().draft && sess().draft.id === it.id) ? sess().draft.text : "";
    // choices shown in a fixed per-item order, so the right answer is not always in the same slot; data-k keeps the content index
    const perm = it.type === "mcq" ? choiceOrder(it.id, it.choices.length) : [];
    if (it.type === "mcq") {
      h.innerHTML = head + `<div class="card"><div class="stem">${para(it.stem)}</div>${confHtml}<div id="ch">${perm.map((k, pos) => `<button class="choice" data-k="${k}" disabled>${String.fromCharCode(65 + pos)}. ${esc(it.choices[k])}</button>`).join("")}</div><div id="fb"></div></div>`;
    } else if (it.type === "num") {
      h.innerHTML = head + `<div class="card"><div class="stem">${para(it.stem)}</div>${confHtml}<div class="row"><input id="numin" inputmode="decimal" placeholder="Your answer${it.unit ? " (" + esc(it.unit) + ")" : ""}" disabled><button class="btn p" id="numgo" disabled>Check</button></div><div id="fb"></div></div>`;
    } else {
      h.innerHTML = head + `<div class="card"><span class="tag">${it.type === "explain" ? "Explain it back" : "Written answer · " + it.points + " pts"}</span><div class="stem">${para(it.stem)}</div>${confHtml}<textarea id="txt" placeholder="Write your answer. Conclusion first, then reasons tied to the facts." disabled>${esc(draft)}</textarea><div class="row" style="margin-top:8px"><button class="btn p" id="txtgo" disabled>Check my answer</button><span class="mute small">Offline check: concept coverage, then you mark against the rubric. Your marks save as you tick.</span></div><div id="fb"></div></div>`;
    }
    h.querySelectorAll("[data-conf]").forEach(b => b.onclick = () => {
      conf = b.dataset.conf; h.querySelectorAll("[data-conf]").forEach(x => x.classList.toggle("on", x === b));
      h.querySelectorAll(".choice,#numin,#numgo,#txt,#txtgo").forEach(x => x.disabled = false);
      const f = h.querySelector("#numin,#txt"); if (f) f.focus();
    });
    // commit = write the answer now: mastery record, mistake log, study time and the session position, in one save
    const commit = (s, extra) => {
      addTime(now() - t0);
      const ss = sess(); const arr = ss ? ss.results : (opts.results = opts.results || []);
      arr.push({ id: it.id, s, conf }); rk = arr.length - 1;
      if (ss) { ss.i = i + 1; delete ss.draft; }
      receipt = record(it.id, s, conf, extra);
    };
    const remark = (s, extra) => { const ss = sess(); const arr = ss ? ss.results : opts.results; if (arr && arr[rk]) arr[rk].s = s; receipt = rerecord(receipt, s, extra); };
    const nextBtn = (label) => `<div class="row" style="margin-top:10px"><button class="btn p" id="nextb">${label || (i + 1 < list.length ? "Next" : "Finish")}</button><span class="small mute">Answer saved.</span></div>`;
    const causePicker = (def) => `<div class="small" style="margin-top:8px"><b>Why did you miss it?</b> (goes to your mistake log) <select id="cause">${Object.entries(CAUSES).map(([k, v]) => `<option value="${k}" ${k === def ? "selected" : ""}>${v}</option>`).join("")}</select></div>`;
    const wireNext = () => { const c = h.querySelector("#cause"); if (c) c.onchange = () => setCause(receipt, c.value); h.querySelector("#nextb").onclick = () => { i++; show(); }; h.querySelector("#nextb").focus(); };
    if (it.type === "mcq") {
      h.querySelectorAll(".choice").forEach(b => b.onclick = () => {
        const k = +b.dataset.k; const ok = k === it.answer; const ms = now() - t0; const def = ms > 120e3 ? "time" : (it.cause[k] || "concept");
        commit(ok ? 1 : 0, ok ? { ms } : { ms, choice: k, cause: def });
        h.querySelectorAll(".choice").forEach(x => { x.disabled = true; const kk = +x.dataset.k; if (kk === it.answer) x.classList.add("right"); else if (kk === k) x.classList.add("wrong"); });
        const confWarn = !ok && conf === "3" ? `<p class="flag">You were sure and wrong: this topic goes on your calibration watch list.</p>` : "";
        h.querySelector("#fb").innerHTML = `<div class="fb ${ok ? "ok" : "bad"}"><b>${ok ? "Correct." : "Not quite."}</b> ${esc(it.feedback[k])}${!ok ? `<p><b>Right answer (${String.fromCharCode(65 + perm.indexOf(it.answer))}):</b> ${esc(it.feedback[it.answer])}</p>` : ""}${confWarn}${!ok ? causePicker(def) : ""}${srcLine(it)}</div>` + nextBtn();
        wireNext();
      });
    } else if (it.type === "num") {
      const check = () => {
        const raw = h.querySelector("#numin").value.replace(/[$,%\s]/g, ""); const v = parseFloat(raw); if (isNaN(v)) return toast("Type a number");
        const tol = it.tol != null ? it.tol : Math.max(0.01, Math.abs(it.answer) * 0.01); const ok = Math.abs(v - it.answer) <= tol; const ms = now() - t0; const def = ms > 180e3 ? "time" : "calculation";
        commit(ok ? 1 : 0, ok ? { ms } : { ms, val: v, cause: def });
        h.querySelector("#numin").disabled = true; h.querySelector("#numgo").disabled = true;
        h.querySelector("#fb").innerHTML = `<div class="fb ${ok ? "ok" : "bad"}"><b>${ok ? "Correct." : `Not quite: the answer is ${it.answer}${it.unit ? " " + esc(it.unit) : ""}.`}</b>${it.formula ? `<p><b>Method:</b> ${esc(it.formula)}</p>` : ""}<ol>${it.solution.map(s => `<li>${esc(s)}</li>`).join("")}</ol>${!ok && it.cause_hint ? `<p><b>Usual mistake:</b> ${esc(it.cause_hint)}</p>` : ""}${!ok && conf === "3" ? `<p class="flag">You were sure and wrong: calibration watch list.</p>` : ""}${!ok ? causePicker(def) : ""}${srcLine(it)}</div>` + nextBtn();
        wireNext();
      };
      h.querySelector("#numgo").onclick = check; h.querySelector("#numin").onkeydown = e => { if (e.key === "Enter") check(); };
    } else {
      const ta = h.querySelector("#txt");
      ta.oninput = () => { const ss = sess(); if (ss) { ss.draft = { id: it.id, text: ta.value.slice(0, 4000) }; saveSoon(); } };
      h.querySelector("#txtgo").onclick = () => {
        const txt = ta.value; if (txt.trim().length < 15) return toast("Write a few sentences first");
        ta.disabled = true; h.querySelector("#txtgo").disabled = true;
        const ms = now() - t0;
        // saved straight away as 0 and "unmarked"; every tick below re-marks the same answer
        commit(0, { ms, text: txt.slice(0, 4000), cause: "concept", unmarked: true });
        h.querySelector("#fb").innerHTML = (it.points ? `<label class="small"><b>Before you read the model answer:</b> how many of the ${it.points} points does this answer earn? <input type="number" id="ipred" min="0" max="${it.points}" step="0.5" style="width:80px"></label>` : "") + gradePanel(it, txt) + nextBtn("Continue");
        const ip = h.querySelector("#ipred"); if (ip) ip.oninput = () => { S.ipred = S.ipred || {}; S.ipred[it.id] = ip.value === "" ? null : +ip.value; saveSoon(); };
        const markNow = () => { const s = rubricScore(h, it); const c = h.querySelector("#cause"); const ip = h.querySelector("#ipred"); remark(s, Object.assign({ cause: c ? c.value : "concept", unmarked: false }, ip && ip.value !== "" ? { pred: +ip.value } : {})); };
        h.querySelectorAll("[data-rub]").forEach(b => b.onchange = markNow);
        const c = h.querySelector("#cause"); if (c) c.onchange = markNow;
        // Continue = the mark is final, even with no box ticked (a zero then reaches scores and the error log)
        h.querySelector("#nextb").onclick = () => { markNow(); i++; show(); };
      };
    }
  }
  show();
}
function coverage(concepts, txt) { const t = " " + txt.toLowerCase().replace(/\s+/g, " ") + " "; return concepts.map(c => ({ label: c.label, hit: c.any.some(k => t.includes(String(k).toLowerCase())) })); }
function gradePanel(it, txt) {
  const cov = coverage(it.concepts, txt); const hits = cov.filter(c => c.hit).length;
  return `<div class="fb"><h3>1. Concept coverage (${hits}/${cov.length})</h3><p class="small mute">A keyword check against the course concepts. It cannot judge your reasoning; the rubric below does.</p><ul class="cov">${cov.map(c => `<li class="${c.hit ? "hit" : "miss"}">${c.hit ? "✓" : "✗"} ${esc(c.label)}</li>`).join("")}</ul>
  <h3>2. Model answer</h3><div>${para(it.model)}</div>
  <h3>3. Mark yourself against the rubric</h3><p class="small mute">Tick a line when your answer does its main task with evidence from the case, in words you can point to. Figures after "e.g." are examples, not all required; a different correct method counts. Do not tick a line for restating a fact the case prints. For a recommendation, check it agrees with your own numbers.</p>
  ${it.rubric.map((r, k) => `<label style="display:block;margin:6px 0"><input type="checkbox" data-rub="${k}" style="width:auto"> <b>${r.pts} pt${r.pts > 1 ? "s" : ""}</b> · ${esc(r.text)}</label>`).join("")}
  <p><b>What a full-mark answer adds:</b> ${esc(it.fullMark)}</p>
  <div class="small"><b>If you lost points, why?</b> <select id="cause">${Object.entries(CAUSES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>${srcLine(it)}</div>`;
}
function rubricScore(h, it) { const tot = it.rubric.reduce((a, r) => a + r.pts, 0); let got = 0; h.querySelectorAll("[data-rub]").forEach(b => { if (b.checked) got += it.rubric[+b.dataset.rub].pts; }); return tot ? got / tot : 0; }

/* ---------- Diagnostic ---------- */
function diagItems() {
  const out = [];
  for (const a of D.areas) {
    const pool = D.items.filter(it => it.area === a.id && (it.type === "mcq" || it.type === "num") && (it.level || 2) <= 2);
    const usedL = new Set(); let k = 0;
    for (const it of shuffle(pool, 11)) { if (k >= (a.id === "P" ? 3 : 2)) break; if (usedL.has(it.lesson)) continue; usedL.add(it.lesson); out.push(it); k++; }
  }
  return interleave(out);
}
VIEWS.diag = (step) => {
  if (S.diag && step !== "again") {
    const r = S.diag;
    view(`<h1>Diagnostic result</h1><p class="mute">Taken ${new Date(r.t).toLocaleString()}. ${r.n} items.</p>
    <div class="card"><table><tr><th>Area</th><th>Diagnostic</th><th>Exp. pts</th><th>Priority</th></tr>${rankedAreas().map((a, i) => `<tr><td>${esc(AREA[a].name)}</td><td>${r.byArea[a] ? `${r.byArea[a].ok}/${r.byArea[a].n}` : "—"}</td><td>${AREA[a].points}</td><td>${i + 1}</td></tr>`).join("")}</table>
    <p><b>Start with:</b> ${esc(AREA[rankedAreas()[0]].name)}. Open its lessons, then practise.</p>
    <div class="row"><a class="btn p" href="#learn/${rankedAreas()[0]}">Go to its lessons</a><a class="btn" href="#diag/again">Retake</a></div></div>`);
    return;
  }
  const list = diagItems();
  view(`<h1>Diagnostic</h1><div class="card"><p>${list.length} quick items across the six exam areas. Rate your confidence, then answer. Don't look anything up: the point is to find gaps.</p><a class="btn p" id="dgo">Begin</a></div>`);
  $("#dgo").onclick = () => startSession("diag", list, { title: "Diagnostic" });
};
DONE.diag = res => {
  const byArea = {}; res.forEach(r => { const a = ITEM[r.id].area; byArea[a] = byArea[a] || { ok: 0, n: 0 }; byArea[a].n++; if (r.s >= 0.7) byArea[a].ok++; });
  S.diag = { t: now(), n: res.length, byArea }; save(); go("diag");
};

/* ---------- Lessons ---------- */
VIEWS.learn = (arg) => {
  if (arg && LES[arg]) return lessonView(LES[arg]);
  const ra = rankedAreas(); const filt = arg && AREA[arg] ? [arg] : ra;
  view(`<h1>Lessons</h1><p class="mute">Grouped by exam area, highest grade impact first. ${final48() ? "<b>Final 48 hours: review mode, lessons you have not opened are hidden.</b>" : "Each lesson: short explanation, then a 3-item check and an explain-back."}</p>
  ${filt.map(a => { const ls = D.lessons.filter(l => l.areas[0] === a && (!final48() || S.lessons[l.id])); if (!ls.length) return ""; return `<div class="card"><h2>${esc(AREA[a].name)} <span class="tag">${AREA[a].points} exp. pts</span></h2>${ls.map(l => { const { m, n } = lessonM(l.id); return `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><a href="#learn/${l.id}" class="grow">${esc(l.title)}</a><span class="small mute">${esc(l.lecture)}</span><span class="tag ${n ? (m >= .75 ? "ok" : m < .5 ? "bad" : "") : ""}">${n ? pct(m) : "new"}</span></div>`; }).join("")}</div>`; }).join("")}`);
};
function lessonView(L) {
  S.lessons[L.id] = S.lessons[L.id] || { opened: now() }; save();
  let k = 0; const t0 = now();
  const render = () => {
    view(`<div class="small"><a href="#learn">← Lessons</a></div><h1>${esc(L.title)}</h1>
    <div class="row small"><span class="tag">${esc(AREA[L.areas[0]].name)}</span><span class="mute">${esc(L.lecture)}</span>${L.inferred ? '<span class="tag inf">inferred</span>' : ""}</div>
    <div class="card"><b>On the exam:</b> ${esc(L.summary)}</div>
    <div class="card" id="chunks">${L.explain.slice(0, k + 1).map((c, j) => `<p><b>${j + 1}.</b> ${esc(c)}</p>`).join("")}
      ${k + 1 < L.explain.length ? `<button class="btn" id="more">Next idea (${k + 2}/${L.explain.length})</button>` : ""}</div>
    ${k + 1 >= L.explain.length ? `
      ${L.example ? `<div class="card"><b>Worked example from class:</b> ${esc(L.example)}</div>` : ""}
      <div class="card"><p><b>Use it when:</b> ${esc(L.useWhen)}</p><p><b>Trap:</b> ${esc(L.trap)}</p>
      ${(L.emphasis || []).length ? `<p><b>The slides flag:</b></p><ul>${L.emphasis.map(e => `<li>${esc(e.text)} <span class="small mute">(${esc(e.source)})</span></li>`).join("")}</ul>` : ""}${srcLine(L)}</div>
      <div class="row"><button class="btn p" id="check">Check yourself (3 items)</button>${D.items.some(it => it.lesson === L.id && it.type === "explain") ? `<button class="btn" id="explain">Explain it back</button>` : ""}</div>` : ""}`);
    const m = $("#more"); if (m) m.onclick = () => { k++; render(); };
    const c = $("#check"); if (c) c.onclick = () => { addTime(now() - t0); const its = shuffle(D.items.filter(it => it.lesson === L.id && (it.type === "mcq" || it.type === "num")), 3).slice(0, 3); startSession("check", its, { title: "Lesson check", lesson: L.id }); };
    const e = $("#explain"); if (e) e.onclick = () => { const its = D.items.filter(it => it.lesson === L.id && it.type === "explain").slice(0, 1); startSession("explain", its, { title: "Explain it back", lesson: L.id }); };
  };
  render();
}
DONE.check = (res, s) => { const ok = res.filter(r => r.s >= .7).length; view(`<h1>Lesson check: ${ok}/${res.length}</h1><div class="card"><p>${ok === res.length ? "Solid. This lesson now comes back by spaced review." : "Missed items are in your mistake log and come back soon."}</p><div class="row"><a class="btn p" href="#practice">Mixed practice</a><a class="btn" href="#learn/${s.lesson}">Reread the lesson</a><a class="btn" href="#learn">All lessons</a></div></div>`); };
DONE.explain = (res, s) => go("learn/" + s.lesson);

/* ---------- Practice ---------- */
VIEWS.practice = (area) => {
  const list = pickSession(10, { area: AREA[area] ? area : null });
  if (!list.length) return view(`<h1>Practice</h1><div class="card">${final48() ? (Object.keys(S.items).some(k => S.items[k].hist.length) ? "Nothing weak left to review. Rest, or reread the Exam strategy page." : "Final 48 hours: practice only brings back items you have already answered, and you have none yet. Read the Exam strategy page and the Prof emphasis page instead.") : "No items available."}</div>`);
  view(`<h1>Practice${AREA[area] ? ": " + esc(AREA[area].name) : ""}</h1><div class="card"><p>10 items, mixed across topics (interleaved), weighted to your weak, high-weight areas. Items you missed come back first. ${final48() ? "<b>Final 48 h: only items you have already seen and are weak on.</b>" : ""}</p><button class="btn p" id="pgo">Start</button> <a class="btn" href="#practice/written">Written answers only</a></div>`);
  $("#pgo").onclick = () => startSession("practice", list, { title: "Practice" });
};
function endPractice(res) {
  const ok = res.filter(r => r.s >= .7).length;
  const sureWrong = res.filter(r => r.s < .7 && r.conf === "3").length;
  view(`<h1>Session done: ${ok}/${res.length}</h1><div class="card"><p>${sureWrong ? `<span class="flag">${sureWrong} sure-but-wrong.</span> Check Calibration.` : "No sure-but-wrong answers this time."}</p><div class="row"><a class="btn p" href="#practice">Another 10</a><a class="btn" href="#dash">Dashboard</a><a class="btn" href="#mistakes">Mistake log</a></div></div>`);
}
const _pr = VIEWS.practice;
VIEWS.practice = (a) => { if (a === "written") { const list = pickSession(3, { types: ["short"] }); view(`<h1>Written answers</h1><div class="card"><p>Exam-style mini-cases. Budget about 1 minute per point, as on the exam.</p><button class="btn p" id="pgo">Start</button></div>`); $("#pgo").onclick = () => startSession("written", list, { title: "Written" }); return; } _pr(a); };
// Topic drill: 10 items from the named lessons (weak topics in the plan), spaced items first
VIEWS.drill = (ids) => {
  const ls = String(ids || "").split(",").filter(id => LES[id]);
  const list = pickSession(10, { lessons: ls });
  view(`<h1>Topic drill</h1><div class="card"><p>${list.length} items from: ${ls.map(id => `<a href="#learn/${id}">${esc(LES[id].title.split(":")[0])}</a>`).join(", ")}. Items you missed or that are due come first.</p><button class="btn p" id="pgo">Start</button></div>`);
  $("#pgo").onclick = () => startSession("practice", list, { title: "Topic drill" });
};

// Spaced retest: new written mini-cases (rubric + model answer) in the areas you lost most on; unseen items first
VIEWS.retest = (areas) => {
  const as = String(areas || "").split(",").filter(a => AREA[a]);
  // exam-level retest items (10 pts, own mini-case) first; older short items only to fill up
  const seenIt = it => S.items[it.id] && S.items[it.id].hist.length;
  let list = pickSession(2, { types: ["short"], areas: as, only: it => it.retest && !seenIt(it) });
  if (list.length < 2) list = list.concat(pickSession(4, { types: ["short"], areas: as }).filter(it => !list.includes(it))).slice(0, 2);
  const pts = list.reduce((a, it) => a + (it.points || 8), 0);
  view(`<h1>Spaced retest</h1><div class="card"><p><b>${list.length} written mini-case${list.length === 1 ? "" : "s"}, ${pts} points, about ${Math.round(pts * budget().perPt) + 2} min</b> in ${as.map(a => esc(AREA[a].name)).join(" and ")}. New questions first; ones you already did come back only if you scored under 75%. Write to the point budget, conclusion first, then tick the rubric.</p><button class="btn p" id="pgo">Start</button></div>`);
  $("#pgo").onclick = () => startSession("written", list, { title: "Spaced retest" });
};
// Error log: every case question where you lost points, with the exact rubric lines you missed (latest grading)
function errorRows() {
  const seen = {}; const rows = [];
  [...S.mocks].reverse().filter(r => r.total != null && r.marks).forEach(r => Object.keys(r.marks).forEach(qid => {
    if (seen[qid]) return; seen[qid] = 1; const q = MOCKQ.find(z => z.id === qid); if (!q) return; const mk = r.marks[qid]; if (mk.pts >= q.points) return;
    const x = D.mocks.map(m => ({ m, c: m.cases.find(c => c.questions.some(z => z.id === qid)) })).find(y => y.c);
    const missed = q.rubric.map((l, k) => ({ l, k })).filter(o => !(mk.ticks || []).includes(o.k)).map(o => o.l);
    rows.push({ q, mk, c: x.c, m: x.m, missed, answer: (r.answers || {})[qid] || "" });
  }));
  return rows.sort((a, b) => (b.q.points - b.mk.pts) / b.q.points - (a.q.points - a.mk.pts) / a.q.points);
}
VIEWS.errors = (mode) => {
  S.errlog = S.errlog || {}; const rows = errorRows(); const skim = mode === "skim";
  const itemMist = [...new Set(S.mistakes.filter(m => !m.resolved && ITEM[m.id] && (ITEM[m.id].type === "short" || ITEM[m.id].type === "explain")).map(m => m.id))];
  if (skim) {
    const by = {}; rows.forEach(r => (by[r.q.area] = by[r.q.area] || []).push(r));
    view(`<h1>Error log: skim</h1><p class="mute">Read only. The rubric lines you missed, by exam area, with your own one-line rules.</p>
    ${D.areas.filter(a => by[a.id]).map(a => `<div class="card"><h2>${esc(a.name)}</h2><ul>${by[a.id].map(r => `<li><b>${esc(r.q.id)}</b> (${r.mk.pts}/${r.q.points}): ${r.missed.map(l => esc(l.text)).join("; ")}${S.errlog[r.q.id] && S.errlog[r.q.id].rule ? `<br><i>Rule: ${esc(S.errlog[r.q.id].rule)}</i>` : ""}</li>`).join("")}</ul></div>`).join("") || `<div class="card mute">No lost points logged yet.</div>`}`);
    return;
  }
  view(`<h1>Error log</h1><p class="mute">Every case question where you lost points, worst first. For each: write the conclusion and a two-sentence defence (3 min), then open the lines you missed and compare. Then write a one-line rule you will use on Saturday.</p>
  ${itemMist.length ? `<div class="card"><p>${itemMist.length} written mini-case${itemMist.length > 1 ? "s" : ""} below 70% as well. <button class="btn s" id="imgo">Rewrite them (rubric + model answer)</button></p></div>` : ""}
  ${rows.map((r, k) => { const e = S.errlog[r.q.id] || {}; return `<div class="card" data-er="${k}"><h2>${esc(r.q.id)} · ${esc(AREA[r.q.area].name)} · ${r.mk.pts}/${r.q.points} ${e.done ? '<span class="tag ok">rewritten</span>' : ""}</h2>
    <details><summary>Case: ${esc(r.c.title)}</summary>${para(r.c.text)}${(r.c.exhibits || []).map(x => `<div class="exh"><h3>${esc(x.title)}</h3><table><tr>${x.columns.map(h => `<th>${esc(h)}</th>`).join("")}</tr>${x.rows.map(rw => `<tr>${rw.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</table></div>`).join("")}</details>
    ${para(r.q.prompt)}
    <textarea data-ew style="min-height:110px" placeholder="Conclusion, then two sentences that defend it with case evidence.">${esc(e.text || "")}</textarea>
    <details ${e.done ? "open" : ""} data-eo><summary><b>Compare: the ${r.missed.length} rubric line${r.missed.length > 1 ? "s" : ""} you missed</b></summary><ul>${r.missed.map(l => `<li>${l.pts} pt${l.pts > 1 ? "s" : ""} · ${esc(l.text)}</li>`).join("")}</ul><p><b>Full mark adds:</b> ${esc(r.q.fullMark)}</p><details><summary>Model answer</summary>${para(r.q.model)}</details>
    <label class="small">Your one-line rule <input data-erule value="${esc(e.rule || "")}" placeholder="e.g. Name the rival and the number before the judgement."></label></details></div>`; }).join("") || `<div class="card mute">No lost points logged yet. Grade a case and it appears here.</div>`}`);
  document.querySelectorAll("[data-er]").forEach(card => {
    const r = rows[+card.dataset.er]; const e = () => (S.errlog[r.q.id] = S.errlog[r.q.id] || {});
    card.querySelector("[data-ew]").oninput = ev => { e().text = ev.target.value; e().t = now(); saveSoon(); };
    card.querySelector("[data-eo]").ontoggle = ev => { if (ev.target.open) { e().done = true; save(); } };
    card.querySelector("[data-erule]").oninput = ev => { e().rule = ev.target.value; saveSoon(); };
  });
  const b = $("#imgo"); if (b) b.onclick = () => startSession("written", itemMist.slice(0, 6).map(id => ITEM[id]), { title: "Written rewrites" });
};

// Wednesday: the mock B questions you lost most on, each with one fact changed. Does your answer flip, and why?
// #flips/<set>/<from>/<n>: set B = mock B, sun = Sunday's cases; questions ranked by share of points lost
const FLIPSETS = { B: { cases: () => mockById("B").cases.map(c => c.id), name: "mock B" }, sun: { cases: () => SUN, name: "Sunday" } };
VIEWS.flips = (set, from, n) => {
  S.flipAns = S.flipAns || {}; const fs = FLIPSETS[set] || FLIPSETS.B; const ids = fs.cases(); from = +from || 0; n = +n || 3;
  const lostIds = lostQs(ids).map(x => x.q.id); const pool = FLIPS.filter(f => ids.some(c => (caseOf(c) || { c: { questions: [] } }).c.questions.some(q => q.id === f.of)));
  const list = pool.filter(f => lostIds.includes(f.of)).sort((a, b) => lostIds.indexOf(a.of) - lostIds.indexOf(b.of)).slice(from, from + n);
  const show = list.length ? list : lostIds.length ? [] : pool.slice(from, from + n);
  view(`<h1>One fact changed</h1><p class="mute">${list.length ? `The ${esc(fs.name)} questions you lost most on` : lostIds.length ? "No more questions below full marks here: use the time on the error log." : `Grade ${esc(fs.name)} first; until then, examples`}. Same case, one fact flipped. About 10 minutes each: say whether your recommendation or conclusion changes, and show the reasoning that decides it. Then compare with the key.</p>
  ${show.map((f, k) => { const q = MOCKQ.find(z => z.id === f.of); const x = D.mocks.map(m => m.cases.find(cc => cc.questions.some(z => z.id === f.of))).find(Boolean); const a = S.flipAns[f.id] || {}; return `<div class="card" data-fl="${k}"><h2>${esc(f.of)} · ${q ? q.points + " pts originally" : ""}</h2>
    <details><summary>Case: ${esc(x ? x.title : "")}</summary>${x ? para(x.text) + (x.exhibits || []).map(e => `<div class="exh"><h3>${esc(e.title)}</h3><table><tr>${e.columns.map(h => `<th>${esc(h)}</th>`).join("")}</tr>${e.rows.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</table></div>`).join("") : ""}</details>
    <div class="banner"><b>Changed fact (use this instead of the case):</b> ${esc(f.change)}</div>${para(f.prompt)}
    <textarea data-fa style="min-height:120px" placeholder="Does it flip? Conclusion first, then the number or fact that decides it.">${esc(a.text || "")}</textarea>
    <details data-fk ${a.open ? "open" : ""}><summary><b>Key</b></summary>${para(f.key)}<p class="small"><b>Tick what your answer did:</b></p>${f.checks.map((ch, j) => `<label style="display:block;margin:4px 0"><input type="checkbox" data-fc="${j}" style="width:auto" ${(a.ticks || []).includes(j) ? "checked" : ""}> ${esc(ch)}</label>`).join("")}</details></div>`; }).join("")}`);
  document.querySelectorAll("[data-fl]").forEach(card => {
    const f = show[+card.dataset.fl]; const a = () => (S.flipAns[f.id] = S.flipAns[f.id] || {});
    card.querySelector("[data-fa]").oninput = ev => { a().text = ev.target.value; a().t = now(); saveSoon(); };
    card.querySelector("[data-fk]").ontoggle = ev => { if (ev.target.open) { a().open = true; save(); } };
    card.querySelectorAll("[data-fc]").forEach(b => b.onchange = () => { a().ticks = [...card.querySelectorAll("[data-fc]")].filter(x => x.checked).map(x => +x.dataset.fc); save(); });
  });
};

/* ---------- Mistakes ---------- */
VIEWS.mistakes = () => {
  const open = S.mistakes.filter(m => !m.resolved);
  const by = {}; open.forEach(m => (by[m.cause] = by[m.cause] || []).push(m));
  const ids = [...new Set(open.map(m => m.id))];
  view(`<h1>Mistake log</h1><p class="mute">Every miss is logged with its cause. A mistake closes when you get the item right later (not straight away). Open mistakes come back first in practice.</p>
  <div class="kpi">${Object.keys(CAUSES).map(c => `<div><span class="mute small">${c}</span><b>${(by[c] || []).length}</b></div>`).join("")}</div>
  ${ids.some(id => ITEM[id]) ? `<div class="row" style="margin:12px 0"><button class="btn p" id="mgo">Review open mistakes (${Math.min(ids.filter(id => ITEM[id]).length, 10)})</button></div>` : ids.length ? `<p class="small mute">Open mock mistakes close when you mark that question well on a retake of the mock.</p>` : `<div class="card">No open mistakes.</div>`}
  ${Object.keys(CAUSES).filter(c => by[c]).map(c => `<div class="card"><h2>${esc(CAUSES[c])}</h2>${tip(c)}<ul>${[...new Set(by[c].map(m => m.id))].map(id => (m => `<li>${m.mock ? '<span class="tag">Mock</span> ' : ""}${esc(m.text.slice(0, 120))}… <span class="tag">${esc(AREA[m.area].short)}</span></li>`)(mistakeInfo(id))).join("")}</ul></div>`).join("")}`);
  const b = $("#mgo"); if (b) b.onclick = () => startSession("practice", interleave(ids.filter(id => ITEM[id]).slice(0, 10).map(id => ITEM[id])), { title: "Mistake review" });
};
function mistakeInfo(id) {
  if (ITEM[id]) return { text: ITEM[id].stem, area: ITEM[id].area, mock: false };
  const q = MOCKQ.find(q => "mock:" + q.id === id);
  return q ? { text: "Mock " + q.id + ": " + q.prompt, area: q.area, mock: true } : { text: id, area: "F", mock: true };
}
function tip(c) { return `<p class="small mute">${{ concept: "Fix: reread the lesson's 'Use it when' and 'Trap', then explain it back.", misread: "Fix: on the exam, underline the decision word (which, why, how much) and the named competitor before you write.", calculation: "Fix: write the formula first, then numbers. Check base vs complement and this year vs next year.", time: "Fix: budget 1 minute per point and move on at the budget; come back if time is left." }[c]}</p>`; }

/* ---------- Calibration ---------- */
VIEWS.calib = () => {
  const rows = D.areas.map(a => { let n = 0, conf = 0, acc = 0, sureWrong = 0; for (const it of D.items) { if (it.area !== a.id) continue; for (const h of marked(S.items[it.id])) { if (h.c == null) continue; n++; conf += (h.c - 1) / 2; acc += h.s; if (h.c === 3 && h.s < .7) sureWrong++; } } return { a, n, conf: n ? conf / n : 0, acc: n ? acc / n : 0, sureWrong }; });
  view(`<h1>Calibration</h1><p class="mute">Confidence (Guess = 0%, Unsure = 50%, Sure = 100%) against accuracy, per area. A gap above 15 points means you think you know it but you don't: those topics get flagged.</p>
  <div class="card"><table><tr><th>Area</th><th>Answers</th><th>Confidence</th><th>Accuracy</th><th>Sure but wrong</th><th></th></tr>${rows.map(r => { const gap = r.conf - r.acc; return `<tr><td>${esc(r.a.name)}</td><td>${r.n}</td><td>${r.n ? pct(r.conf) : "—"}</td><td>${r.n ? pct(r.acc) : "—"}</td><td>${r.sureWrong}</td><td>${r.n >= 3 && gap > .15 ? '<span class="flag">Overconfident</span>' : r.n >= 3 && gap < -.2 ? '<span class="tag">Underconfident</span>' : ""}</td></tr>`; }).join("")}</table></div>
  <div class="card"><h2>Sure and wrong (latest)</h2><ul>${D.items.filter(it => marked(S.items[it.id]).some(h => h.c === 3 && h.s < .7)).slice(0, 15).map(it => `<li>${esc(it.stem.slice(0, 140))}… <span class="tag">${esc(AREA[it.area].short)}</span></li>`).join("") || "<li class='mute'>None yet.</li>"}</ul></div>`);
};

/* ---------- Mock exam ---------- */
function mockById(id) { return D.mocks.find(m => m.id === id); }
function mockQs(m, scope) { const qs = []; m.cases.forEach(c => c.questions.forEach(q => qs.push(Object.assign({ caseId: c.id }, q)))); return scope ? qs.filter(q => scope.includes(q.id)) : qs; }
function budget(points) { const W = +S.settings.writeMin || 120; const read = Math.round(W * 0.08); return { read, perPt: (W - read - Math.round(W * 0.05)) / 100 }; }
// minutes for a part of a mock: a third of the first-read time per case, plus the per-point budget
function scopeMins(m, scope) { const b = budget(); const W = +S.settings.writeMin || 120; const qs = mockQs(m, scope); const cases = new Set(qs.map(q => q.caseId)).size; const pts = qs.reduce((a, q) => a + q.points, 0); return Math.round((b.read + Math.round(W * 0.05)) * cases / 3 + pts * b.perPt); } // per case: a third of the exam's read + check time
const fullRuns = id => S.mocks.filter(x => x.id === id && !x.scope);
function startMock(id, scope, label) { const m = mockById(id); S.mockRun = { id, started: now(), ended: null, answers: {}, cur: 0, mins: scope ? scopeMins(m, scope) : (+S.settings.writeMin || 120), scope: scope || null, label: label || null }; save(); runMock(); }
VIEWS.mock = (id, step) => {
  if (S.mockRun && S.mockRun.ended == null && (!id || id === S.mockRun.id)) return runMock();
  if (id && step === "grade") return gradeMock(id);
  const W = +S.settings.writeMin || 120; const b = budget();
  const ungraded = S.mocks.filter(x => x.total == null);
  view(`<h1>Mock exam</h1>${ungraded.length ? `<div class="banner">You have ${ungraded.length} submitted mock${ungraded.length > 1 ? "s" : ""} not graded yet: ${ungraded.map(x => `<a href="#mock/${x.id}/grade">${esc(x.label || mockById(x.id).title)}</a>`).join(", ")}. Your answers are saved; grading puts them into your weak topics.</div>` : ""}
  <div class="card"><p>Same format as the real exam: <b>3 short cases, 9 written questions, 100 points</b>, points beside each question, no multiple choice, definitions given in the question. One case is Capsim, one is a real company, one or two are fictional.</p>
  <p>Your writing time is set to <b>${W} minutes</b> (change it in Settings if your sitting has a different length). Pacing: about ${b.read} min to read all three cases first, then <b>${b.perPt.toFixed(2)} min per point</b>, with a few minutes left to check.</p>
  <p class="small mute">The cases are written for practice (inferred). Their figures come from course files where the source line says so.</p>
  ${D.mocks.filter(m => !m.practice).map(m => { const past = fullRuns(m.id).filter(x => x.total != null); return `<div class="row" style="padding:8px 0;border-top:1px solid var(--line)"><b class="grow">${esc(m.title)}</b>${past.length ? `<span class="tag ok">last: ${past[past.length - 1].total}/100</span>` : ""}<button class="btn p" data-start="${m.id}">Start timed</button></div>`; }).join("")}</div>
  <div class="card"><h2>One case, timed</h2><p class="small mute">Redo a single case under its own time budget (first read + ${b.perPt.toFixed(2)} min per point). Graded on its own; it does not change the full-mock score.</p>${D.mocks.map(m => m.cases.map(c => `<div class="row" style="padding:4px 0"><span class="grow">${esc(m.practice ? "Practice" : m.title.replace("Mock exam ", "Mock "))} · ${esc(c.title)} <span class="tag">${c.kind}</span></span><a class="btn s" href="#redo/case/${c.id}">${scopeMins(m, c.questions.map(q => q.id))} min</a></div>`).join("")).join("")}</div>`);
  document.querySelectorAll("[data-start]").forEach(b => b.onclick = () => startMock(b.dataset.start));
};
// #redo/case/<caseId> or #redo/q/<qid,qid>: a timed part of a mock (the plan's "mock B misses" sessions)
VIEWS.redo = (kind, ref) => {
  const m = D.mocks.find(mm => mm.cases.some(c => kind === "case" ? c.id === ref : c.questions.some(q => String(ref).split(",").includes(q.id))));
  if (!m) return go("mock");
  const scope = kind === "case" ? m.cases.find(c => c.id === ref).questions.map(q => q.id) : String(ref).split(",").filter(id => MOCKQ.some(q => q.id === id));
  const qs = mockQs(m, scope); const mins = scopeMins(m, scope);
  const label = kind === "case" ? (m.practice ? `${m.cases.find(c => c.id === ref).title}` : `Case ${ref} redo`) : m.practice ? `${m.cases.find(c => c.id === qs[0].caseId).title} (${qs.length} questions)` : `${m.title.replace("Mock exam ", "Mock ")} questions redo (${qs.map(q => q.id).join(", ")})`;
  if (S.mockRun && S.mockRun.ended == null) return view(`<h1>Timed redo</h1><div class="card"><p>You have a mock in progress. Finish or submit it first.</p><a class="btn p" href="#mock">Back to it</a></div>`);
  view(`<h1>${esc(label)}</h1><div class="card"><p><b>${qs.length} question${qs.length > 1 ? "s" : ""}, ${qs.reduce((a, q) => a + q.points, 0)} points, ${mins} minutes</b> (your writing time ${S.settings.writeMin} min scaled to these points). ${m.practice ? "New case: read the case and exhibits once, then answer in order. Conclusion first, every claim tied to a case number." : "Write cold: do not reread the model answer first."}</p><ul>${qs.map(q => `<li>${esc(q.id)} · ${q.points} pts · ${esc(AREA[q.area].name)}</li>`).join("")}</ul><button class="btn p" id="rgo">Start timed</button></div>`);
  $("#rgo").onclick = () => startMock(m.id, scope, label);
};
let mockTimer = null;
function runMock() {
  const R = S.mockRun; const m = mockById(R.id); const qs = mockQs(m, R.scope); const q = qs[R.cur]; const c = m.cases.find(x => x.id === q.caseId);
  const b = budget(); const tq = Math.round(q.points * b.perPt); const last = qs.length - 1;
  view(`<div class="timer"><span id="tleft"></span><span>${R.label ? esc(R.label) + " · " : ""}Q${R.cur + 1}/${qs.length} · ${q.points} pts · budget ${tq} min</span></div>
  <div class="qnav" style="margin:10px 0">${qs.map((x, k) => `<button class="btn s ${k === R.cur ? "cur" : ""} ${(R.answers[x.id] || "").trim() ? "done" : ""}" data-q="${k}">Q${k + 1}·${x.points}</button>`).join("")}</div>
  <div class="card"><h2>Case ${m.cases.indexOf(c) + 1}: ${esc(c.title)} <span class="tag">${c.kind}</span></h2><details ${R.cur === 0 || qs[R.cur - 1].caseId !== q.caseId ? "open" : ""}><summary>Case text and exhibits</summary>${para(c.text)}${(c.exhibits || []).map(e => `<div class="exh"><h3>${esc(e.title)}</h3><table><tr>${e.columns.map(h => `<th>${esc(h)}</th>`).join("")}</tr>${e.rows.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</table></div>`).join("")}</details></div>
  <div class="card"><b>Question ${R.cur + 1} (${q.points} points).</b>${para(q.prompt)}<textarea id="ans" style="min-height:220px" placeholder="Conclusion first. Then the reasons, each tied to a case fact or number.">${esc(R.answers[q.id] || "")}</textarea>
  <div class="row" style="margin-top:8px">${R.cur > 0 ? `<button class="btn" id="prev">← Previous</button>` : ""}<span class="grow"></span>${R.cur < last ? `<button class="btn p" id="nxt">Next →</button>` : ""}<button class="btn" id="sub">Submit</button></div></div>`);
  // always write into the live S.mockRun (another tab may have refreshed S)
  const run = () => S.mockRun || R;
  const ta = $("#ans"); ta.oninput = () => { run().answers[q.id] = ta.value; saveSoon(); }; ta.onblur = save;
  const goQ = k => { run().answers[q.id] = ta.value; run().cur = k; save(); runMock(); };
  document.querySelectorAll("[data-q]").forEach(x => x.onclick = () => goQ(+x.dataset.q));
  const p = $("#prev"); if (p) p.onclick = () => goQ(R.cur - 1);
  const n = $("#nxt"); if (n) n.onclick = () => goQ(R.cur + 1);
  $("#sub").onclick = () => { if (!confirm("Submit and grade?")) return; const r = run(); r.answers[q.id] = ta.value; r.ended = now(); S.mocks.push({ id: r.id, started: r.started, ended: r.ended, mins: r.mins, answers: r.answers, marks: {}, total: null, scope: r.scope || null, label: r.label || null }); S.mockRun = null; save(); go("mock/" + r.id + "/grade"); };
  clearInterval(mockTimer);
  const tick = () => { const el = $("#tleft"); if (!el) return clearInterval(mockTimer); const left = R.started + R.mins * 60e3 - now(); const mm = Math.floor(Math.abs(left) / 60e3), ss = Math.floor(Math.abs(left) / 1e3) % 60; el.textContent = left >= 0 ? `${mm}:${String(ss).padStart(2, "0")} left` : `Time over by ${mm}:${String(ss).padStart(2, "0")}`; };
  tick(); mockTimer = setInterval(tick, 1000);
}
function gradeMock(id) {
  // an ungraded run first; otherwise the latest FULL mock (so "#mock/B/grade" reopens mock B's model answers after a redo)
  const rev = [...S.mocks].reverse(); const run = rev.find(x => x.id === id && x.total == null) || rev.find(x => x.id === id && !x.scope) || rev.find(x => x.id === id); const m = mockById(id); if (!run) return go("mock");
  const qs = mockQs(m, run.scope); const maxPts = qs.reduce((a, q) => a + q.points, 0);
  run.draft = run.draft || {}; // ticks and causes saved as you mark, so closing the page mid-grading loses nothing
  view(`<h1>Grade ${esc(run.label || m.title)}</h1><p class="mute">Mark each answer against the rubric. Be strict: tick a line only if your answer does it in words a marker could point to. Every tick is saved at once. Time used: ${Math.round((run.ended - run.started) / 60e3)} min of ${run.mins || S.settings.writeMin}.</p>
  ${qs.map((q, k) => `<div class="card" data-qq="${k}"><h2>Q${k + 1} · ${q.points} pts · ${esc(AREA[q.area].name)}</h2>${para(q.prompt)}<h3>Your answer</h3><div class="fb">${para(run.answers[q.id] || "(blank)")}</div><label class="small"><b>Before you read the model answer:</b> how many of the ${q.points} points does this answer earn? <input type="number" data-pred min="0" max="${q.points}" step="0.5" style="width:80px"></label>${gradePanel(q, run.answers[q.id] || "")}</div>`).join("")}
  <div class="card"><button class="btn p" id="fin">${run.total != null ? "Update marks" : "Save marks"}</button></div>`);
  document.querySelectorAll("[data-qq]").forEach(card => {
    const q = qs[+card.dataset.qq]; const d = run.draft[q.id] || (run.marks[q.id] && run.marks[q.id].ticks ? { ticks: run.marks[q.id].ticks, cause: run.marks[q.id].cause } : null);
    const pd = run.draft[q.id] && run.draft[q.id].pred != null ? run.draft[q.id].pred : run.marks[q.id] && run.marks[q.id].pred;
    if (d) { (d.ticks || []).forEach(k => { const b = card.querySelector(`[data-rub="${k}"]`); if (b) b.checked = true; }); if (d.cause) card.querySelector("#cause").value = d.cause; }
    if (pd != null) card.querySelector("[data-pred]").value = pd;
    const keep = () => { const pv = card.querySelector("[data-pred]").value; run.draft[q.id] = { ticks: [...card.querySelectorAll("[data-rub]")].filter(b => b.checked).map(b => +b.dataset.rub), cause: card.querySelector("#cause").value, pred: pv === "" ? null : +pv }; save(); };
    card.querySelectorAll("[data-rub]").forEach(b => b.onchange = keep); card.querySelector("#cause").onchange = keep; card.querySelector("[data-pred]").oninput = keep;
  });
  $("#fin").onclick = () => {
    // a re-grade replaces the earlier marks of this run (no double counting)
    if (run.gradedAt) { const g = run.gradedAt; Object.values(S.items).forEach(r => { r.hist = r.hist.filter(h => h.run !== g); }); S.mistakes = S.mistakes.filter(mm => mm.run !== g); }
    const g = now(); run.gradedAt = g; let total = 0;
    document.querySelectorAll("[data-qq]").forEach(card => { const q = qs[+card.dataset.qq]; const s = rubricScore(card, q); const pts = Math.round(s * q.points * 2) / 2; const blank = !(run.answers[q.id] || "").trim(); const cause = blank ? "time" : card.querySelector("#cause").value;
      const pv = card.querySelector("[data-pred]").value;
      run.marks[q.id] = { pts, cause, ticks: [...card.querySelectorAll("[data-rub]")].filter(b => b.checked).map(b => +b.dataset.rub), pred: pv === "" ? null : +pv }; total += pts;
      // feed the area mastery through a synthetic item record per mock question
      const key = "mock:" + q.id; S.items[key] = S.items[key] || { box: 0, due: 0, hist: [] }; S.items[key].hist.push({ t: g, s, c: null, run: g });
      if (s >= .7) S.mistakes.filter(mm => mm.id === key && !mm.resolved).forEach(mm => mm.resolved = true);
      if (s < .7) S.mistakes.push({ id: key, t: g, cause, area: q.area, resolved: false, mock: true, run: g });
    });
    run.total = Math.round(total * 2) / 2; run.max = maxPts; delete run.draft; save();
    view(`<h1>${esc(run.label || m.title)}: ${run.total}/${maxPts}</h1><div class="card"><table><tr><th>Q</th><th>Area</th><th>Points</th><th>You predicted</th></tr>${qs.map((q, k) => `<tr><td>${esc(q.id)}</td><td>${esc(AREA[q.area].name)}</td><td>${run.marks[q.id].pts}/${q.points}</td><td>${run.marks[q.id].pred != null ? run.marks[q.id].pred + (run.marks[q.id].pred - run.marks[q.id].pts >= 2 ? ' <span class="flag">over by ' + (run.marks[q.id].pred - run.marks[q.id].pts) + '</span>' : "") : "—"}</td></tr>`).join("")}</table><p class="small mute">Lost points are listed, rubric line by rubric line, in the <a href="#errors">error log</a>.</p><div class="row" style="margin-top:10px"><a class="btn p" href="#plan">Plan</a><a class="btn" href="#dash">Dashboard</a><a class="btn" href="#mock">Mocks</a></div></div>`);
  };
}
function mockMastery(a) { let n = 0; for (const q of MOCKQ) { if (q.area === a && S.items["mock:" + q.id]) n++; } return { n }; }

/* ---------- Dashboard ---------- */
VIEWS.dash = () => {
  const days = Object.entries(S.time).sort(); const totalMin = Math.round(days.reduce((a, [, v]) => a + v, 0) / 60e3);
  const att = Object.entries(S.items).filter(([k]) => !k.startsWith("mock:")).reduce((a, [, r]) => a + marked(r).length, 0);
  const acc = (() => { let s = 0, n = 0; for (const [k, r] of Object.entries(S.items)) { if (k.startsWith("mock:")) continue; marked(r).forEach(h => { s += h.s; n++; }); } return n ? s / n : 0; })();
  const ra = rankedAreas(); const mocksDone = S.mocks.filter(m => m.total != null); const fullDone = mocksDone.filter(m => !m.scope);
  const open = S.mistakes.filter(m => !m.resolved); const by = {}; open.forEach(m => by[m.cause] = (by[m.cause] || 0) + 1);
  const expected = D.areas.reduce((a, x) => a + x.points * areaM(x.id).m, 0);
  view(`<h1>Dashboard</h1>
  <div class="kpi"><div><span class="mute small">Study time</span><b>${totalMin} min</b></div><div><span class="mute small">Answers</span><b>${att}</b></div><div><span class="mute small">Accuracy</span><b>${att ? pct(acc) : "—"}</b></div><div><span class="mute small">Open mistakes</span><b>${new Set(open.map(m => m.id)).size}</b></div><div><span class="mute small">Mock</span><b>${fullDone.length ? fullDone[fullDone.length - 1].total + "/100" : "—"}</b></div><div><span class="mute small">Mastery-weighted score</span><b>${Math.round(expected)}/100</b></div></div>
  <div class="card"><h2>Mastery by exam area (priority order)</h2>${ra.map(a => { const { m, n } = areaM(a); const mm = mockMastery(a); return `<div style="margin:10px 0"><div class="row"><b class="grow">${esc(AREA[a].name)}</b><span class="small mute">${AREA[a].points} exp. pts · ${n} items${mm.n ? " · mock counted" : ""}</span></div><div class="meter"><i style="width:${pct(m)};background:${m >= .75 ? "var(--ok)" : m < .5 ? "var(--bad)" : "var(--acc)"}"></i></div><span class="small">${n ? pct(m) : "not tested yet"}</span></div>`; }).join("")}</div>
  <div class="card"><h2>Mistakes by cause</h2>${Object.keys(CAUSES).map(c => `<span class="tag ${by[c] ? "bad" : ""}">${c}: ${by[c] || 0}</span>`).join(" ")}</div>
  <div class="card"><h2>Study time by day</h2><table>${days.map(([d, v]) => `<tr><td>${d}</td><td>${Math.round(v / 60e3)} min</td></tr>`).join("") || "<tr><td class='mute'>No sessions yet.</td></tr>"}</table></div>
  <div class="card"><h2>Mocks</h2>${mocksDone.map(x => `<div>${esc(x.label || mockById(x.id).title)}: <b>${x.total}/${x.max || 100}</b> in ${Math.round((x.ended - x.started) / 60e3)} min</div>`).join("") || "<span class='mute'>None yet.</span>"}</div>`);
};

/* ---------- Plan: Sun 13 - Sat 19 Dec, weighted to the weakest topics in the saved results ---------- */
// Evidence per lesson (topic) from lesson checks and practice; evidence per exam area from graded mocks.
// Mock A counts half: it went badly through poor focus, so its marks are weaker evidence of a content gap.
const MOCK_WEIGHT = { A: 0.5 };
function lessonEvidence(id) {
  const sc = D.items.filter(it => it.lesson === id).map(it => itemScore(it.id)).filter(x => x != null);
  return { n: sc.length, acc: sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null };
}
function mockEvidence() {
  const byArea = {}; const runs = [];
  S.mocks.filter(r => r.total != null).forEach(r => {
    const m = mockById(r.id); if (!m) return; const w = !r.scope && MOCK_WEIGHT[r.id] != null ? MOCK_WEIGHT[r.id] : 1; // focused redos count fully
    const qs = mockQs(m, r.scope).map(q => ({ q, pts: r.marks[q.id] ? r.marks[q.id].pts : 0, cause: r.marks[q.id] && r.marks[q.id].cause }));
    runs.push({ r, m, qs });
    qs.forEach(({ q, pts }) => { const e = byArea[q.area] = byArea[q.area] || { got: 0, max: 0, wgot: 0, wmax: 0 }; e.got += pts; e.max += q.points; e.wgot += w * pts; e.wmax += w * q.points; });
  });
  Object.values(byArea).forEach(e => { e.pct = e.max ? e.got / e.max : null; e.weak = e.wmax ? 1 - e.wgot / e.wmax : null; });
  return { byArea, runs };
}
function weakTopics() {
  const mk = mockEvidence(); let anyData = false;
  const rows = D.lessons.map(L => {
    const le = lessonEvidence(L.id); const a = L.areas[0]; const ma = mk.byArea[a];
    let weak = null;
    if (le.n) { anyData = true; const lw = 1 - le.acc; weak = le.n >= 2 ? lw : 0.5 * lw + 0.25; if (ma && ma.weak != null) weak = 0.7 * weak + 0.3 * ma.weak; }
    else if (ma && ma.weak != null) { anyData = true; weak = 0.8 * ma.weak; }
    return { L, le, ma, weak, area: a };
  });
  // no saved results: rank by exam weight alone (inferred), so the plan still runs
  rows.forEach(r => { r.score = (r.weak != null ? r.weak : (anyData ? 0.3 : 0.5)) * Math.sqrt(AREA[r.area].points / 17); });
  // ties (lessons known only through their area's mock marks): exam-style written items first, then course order
  const examItems = id => D.items.filter(it => it.lesson === id && (it.type === "short" || it.level === 3)).length;
  rows.forEach((r, k) => { r.ex = examItems(r.L.id); r.k = k; });
  rows.sort((x, y) => y.score - x.score || y.ex - x.ex || x.k - y.k);
  return { rows, anyData, mk };
}
// The six plan topics are fixed the first time the plan is built (so Monday re-tests Sunday's topics: spacing).
// "Recompute" rebuilds them from the latest results; they are also rebuilt once when results first appear.
function planTopics(force) {
  const w = weakTopics();
  if (force || !S.planTopics || (!S.planTopics.fromData && w.anyData) || S.planTopics.ids.some(id => !LES[id])) {
    // spread the six over the weak areas: at most 2 per area unless the lesson's own scores show it is weak
    const pick = [], per = {};
    for (const r of w.rows) { if (pick.length >= 6) break; const own = r.le.n >= 2 && r.le.acc < 0.6; if (!own && (per[r.area] || 0) >= 2) continue; pick.push(r.L.id); per[r.area] = (per[r.area] || 0) + 1; }
    S.planTopics = { t: now(), fromData: w.anyData, ids: pick }; save();
  }
  return { ids: S.planTopics.ids, w };
}
function mockBMisses() {
  const runs = fullRuns("B").filter(r => r.total != null); if (!runs.length) return null;
  const r = runs[runs.length - 1]; const m = mockById("B");
  const qs = mockQs(m).map(q => ({ q, lost: q.points - (r.marks[q.id] ? r.marks[q.id].pts : 0) })).sort((a, b) => b.lost - a.lost);
  const byCase = {}; qs.forEach(x => byCase[x.q.caseId] = (byCase[x.q.caseId] || 0) + x.lost);
  const worstCase = Object.keys(byCase).sort((a, b) => byCase[b] - byCase[a])[0];
  return { r, top: qs.filter(x => x.lost > 0).slice(0, 3), worstCase, caseLost: byCase[worstCase] };
}
const lname = id => esc(LES[id].title.split(":")[0]);
function hm(h, m) { const d = new Date(2026, 0, 1, h, m); return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
// ---- day sessions: every step is a timed written run graded against a rubric, or a rewrite of your own lost points ----
const caseOf = id => { for (const m of D.mocks) for (const c of m.cases) if (c.id === id) return { m, c }; return null; };
function lastMark(qid) { const rs = S.mocks.filter(r => r.total != null && r.marks && r.marks[qid]); return rs.length ? rs[rs.length - 1].marks[qid] : null; }
function caseState(id) {
  const x = caseOf(id); if (!x) return null; const qs = x.c.questions; const ms = qs.map(q => lastMark(q.id));
  if (ms.every(Boolean)) return { done: true, txt: `${ms.reduce((a, k) => a + k.pts, 0)}/${qs.reduce((a, q) => a + q.points, 0)}` };
  const open = S.mockRun && S.mockRun.ended == null && (S.mockRun.scope || []).some(q => qs.some(z => z.id === q));
  const ungraded = S.mocks.some(r => r.total == null && (r.scope || mockQs(mockById(r.id)).map(z => z.id)).some(q => qs.some(z => z.id === q)));
  return { done: false, txt: open ? "in progress" : ungraded ? "submitted: grade it" : "" };
}
function caseStep(id, what) {
  const x = caseOf(id); const mins = scopeMins(x.m, x.c.questions.map(q => q.id)); const st = caseState(id); const pts = x.c.questions.reduce((a, q) => a + q.points, 0);
  return `<b>${what}</b>: <a href="#redo/case/${id}">${esc(x.c.title)}</a> · 3 questions, ${pts} pts, <b>${mins} min</b> timed, then grade it (about 10 min)${st && st.txt ? ` <span class="tag ${st.done ? "ok" : ""}">${st.done ? "done " : ""}${st.txt}</span>` : ""}`;
}
// questions you lost most on, across the given cases (latest grading), as a share of their points
function lostQs(caseIds) {
  const out = []; caseIds.forEach(id => { const x = caseOf(id); if (!x) return; x.c.questions.forEach(q => { const mk = lastMark(q.id); if (mk && mk.pts < q.points) out.push({ q: Object.assign({ caseId: id }, q), lost: q.points - mk.pts, frac: (q.points - mk.pts) / q.points }); }); });
  return out.sort((a, b) => b.frac - a.frac || b.lost - a.lost);
}
function lostAreas(caseIds, k, dflt) {
  const by = {}; lostQs(caseIds).forEach(x => by[x.q.area] = (by[x.q.area] || 0) + x.frac);
  const a = Object.keys(by).sort((x, y) => by[y] - by[x]).slice(0, k);
  return a.length ? a : dflt;
}
const retestStep = (areas, mins, why) => `<b>Spaced retest</b> (${mins} min): <a href="#retest/${areas.join(",")}">2 new written mini-cases</a> in ${areas.map(a => esc(AREA[a].name)).join(" and ")} ${why}. Write each to its point budget, then tick the rubric.`;
const SUN = ["C1", "C2"], MON = ["C3"];
// "one fact changed": the questions you lost most on, each with one fact flipped, so the reasoning is retested, not the memory of the model answer
function flipStep(set, from, n, caseIds, name, pending, mins, which) {
  const L = lostQs(caseIds); const has = FLIPS.filter(f => L.slice(from, from + n).some(x => x.q.id === f.of)).length;
  if (!L.length) return `<b>One fact changed</b> (${mins} min) on ${which || "the " + n} ${name} questions you lose most on ${pending}`;
  if (!has) return `<b>Error log</b> (${mins} min): <a href="#errors">${name} questions below full marks</a>: conclusion plus a two-sentence defence, then compare with the rubric lines you missed.`;
  return `<b>One fact changed</b> (${mins} min): <a href="#flips/${set}/${from}/${n}">${which || "the " + n} ${name} questions you lost most on (${L.slice(from, from + n).map(x => esc(x.q.id)).join(", ")})</a>, each with one fact flipped. About 10 min each: does your conclusion change, and which number decides it? Then the key.`;
}
// Thursday's unseen cases and Wednesday's one-fact-changed questions (filled in from content when present)
const THU_CASES = ["D1", "D2"];
const FLIPS = (D.flips || []);
const lk = id => lname(id);
function weakHtml() {
  const { rows, anyData, mk } = weakTopics(); const ids = [];
  const top = rows.filter(r => r.weak != null).slice(0, 8);
  const mockRows = mk.runs.map(({ r, m, qs }) => `<tr><td>${esc(r.label || m.title)}${!r.scope && MOCK_WEIGHT[r.id] != null ? ` <span class="small mute">(counts ${MOCK_WEIGHT[r.id]}×: focus)</span>` : ""}</td><td>${r.total}/${r.max || qs.reduce((a, x) => a + x.q.points, 0)}</td><td class="small">${qs.filter(x => x.pts < x.q.points).sort((a, b) => (b.q.points - b.pts) - (a.q.points - a.pts)).slice(0, 4).map(x => `${esc(x.q.id)} ${esc(AREA[x.q.area].short)} −${x.q.points - x.pts}`).join(" · ")}</td></tr>`).join("");
  const ungraded = S.mocks.filter(x => x.total == null);
  return `<div class="card"><h2>Your weakest topics (saved results in this browser)</h2>
  ${!anyData ? `<p class="flag">No lesson scores or graded mocks are saved in this browser yet, so topics are ranked by exam weight only.${ungraded.length ? ` You have ${ungraded.length} submitted mock${ungraded.length > 1 ? "s" : ""} not graded: <a href="#mock/${ungraded[0].id}/grade">grade it</a> and the plan re-ranks.` : " If you did mock A in another browser, Export there (Settings) and Import here."}</p>` : ""}
  ${mockRows ? `<h3>Mocks</h3><table><tr><th>Mock</th><th>Score</th><th>Most points lost</th></tr>${mockRows}</table>` : ""}
  ${Object.keys(mk.byArea).length ? `<p class="small">By area across graded mocks: ${D.areas.filter(a => mk.byArea[a.id]).map(a => `${esc(a.short)} ${pct(mk.byArea[a.id].pct)}`).join(" · ")}</p>` : ""}
  ${top.length ? `<h3>Topics</h3><table><tr><th>Topic</th><th>Lesson items</th><th>Mock area</th></tr>${top.map(r => `<tr><td>${lk(r.L.id)}${ids.includes(r.L.id) ? ' <span class="tag">in plan</span>' : ""}</td><td>${r.le.n ? `${pct(r.le.acc)} of ${r.le.n}` : "—"}</td><td>${r.ma ? `${esc(AREA[r.area].short)} ${pct(r.ma.pct)}` : "—"}</td></tr>`).join("")}</table>` : ""}
  <p class="small mute">The retests in the plan follow the areas where you lost the most rubric points, so they update each time you grade.</p></div>`;
}
/* ---------- Plan (rebuilt 2026-12-13): pretest, four learning days (one quarter of the course each), mock B, light recall ---------- */
// Quarters follow the course's own lessons, about 25 expected exam points each; Capsim sits in quarter 3.
const QUARTERS = [
  { n: 1, name: "Framing the decision and the industry", blocks: [
    { mins: 40, goal: "Frame any decision (what, who, by when) and find the cause behind the signs.", ls: ["frame-decision", "root-cause-5whys", "strategic-choice", "tactical"] },
    { mins: 35, goal: "Explain strategy as fit and trade-offs, and where value is created and who captures it.", ls: ["fit", "value-capture", "business-model"] },
    { mins: 45, goal: "Judge whether an industry is worth competing in, and predict one named rival's next move.", ls: ["five-forces", "strategic-groups", "competitor", "nonmarket"] }] },
  { n: 2, name: "Inside the firm and competitive moves", blocks: [
    { mins: 40, goal: "Separate a real source of advantage from what every rival already has.", ls: ["vrio", "vrio-stress-test", "cost-diff"] },
    { mins: 30, goal: "Show how a focused firm wins by giving things up.", ls: ["airborne", "southwest"] },
    { mins: 35, goal: "Predict how competition plays out: first movers, copycats and the end-game.", ls: ["first-mover-advantage", "competitive-end-game"] },
    { mins: 40, goal: "Read the financials from sign to cause, and say why a plan fails in action.", ls: ["financial-diagnosis", "implementation-barriers-change", "eharmony-decision"] }] },
  { n: 3, name: "Capsim and recommending under uncertainty", blocks: [
    { mins: 35, goal: "Read a segment page and place a product against what its buyers want.", ls: ["capsim-segment-page", "capsim-position-age-mtbf", "capsim-price-range"] },
    { mins: 35, goal: "Work out which product earns its keep: contribution, awareness, accessibility, forecast.", ls: ["capsim-contribution-margin", "capsim-awareness-accessibility", "forecasting-capsim"] },
    { mins: 40, goal: "Decide on capacity, automation and money, and read the scorecard.", ls: ["capsim-capacity-automation", "capsim-finance", "capsim-scorecard-turnaround"] },
    { mins: 25, goal: "Write a recommendation that commits, answers the strongest objection, and names the assumption and the trigger.", ls: ["recommend"] }] },
  { n: 4, name: "Corporate strategy, value and going global", blocks: [
    { mins: 40, goal: "Measure value created and captured: added value, the value stick, blue ocean.", ls: ["added-value-ikea", "value-stick", "blue-ocean", "design-thinking"] },
    { mins: 45, goal: "Decide when a firm should own a business: diversification and make-or-buy.", ls: ["diversification", "diversification-value", "disney-assignment", "vertical-integration"] },
    { mins: 35, goal: "Test whether an advantage travels abroad, and defend a recommendation point first.", ls: ["global-strategy", "walmart-assignment", "present-defend"] }] }
];
const QLES = q => QUARTERS[q - 1].blocks.flatMap(b => b.ls).filter(id => LES[id]);
const QBEFORE = q => QUARTERS.filter(Q => Q.n < q).flatMap(Q => QLES(Q.n));
const seenIt = it => !!(S.items[it.id] && S.items[it.id].hist.length);
const hmm = m => hm(Math.floor(m / 60), m % 60);
function setRec(key) { return (S.sets || {})[key] || null; }
function setDone(key, res) { S.sets = S.sets || {}; S.sets[key] = { t: now(), ok: res.filter(r => r.s >= .7).length, n: res.length }; save(); }
const setTag = key => { const r = setRec(key); return r ? { done: true, txt: `done ${r.ok}/${r.n}` } : null; };
// state of a timed set of case questions: graded score, in progress, or waiting to be graded
function qState(ids) {
  const ms = ids.map(lastMark); if (ms.every(Boolean)) { const tot = ids.reduce((a, id) => a + MOCKQ.find(q => q.id === id).points, 0); return { done: true, txt: `done ${ms.reduce((a, k) => a + k.pts, 0)}/${tot}` }; }
  const open = S.mockRun && S.mockRun.ended == null && (S.mockRun.scope || []).some(q => ids.includes(q));
  const ungraded = S.mocks.some(r => r.total == null && (r.scope || []).some(q => ids.includes(q)));
  return open ? { done: false, txt: "in progress" } : ungraded ? { done: false, txt: "submitted: grade it" } : null;
}

/* pretest: 4 quick items per quarter, one or two per focus block, low stakes */
function pretestItems() {
  const out = [];
  QUARTERS.forEach(Q => Q.blocks.forEach((b, k) => {
    const all = D.items.filter(it => b.ls.includes(it.lesson) && (it.type === "mcq" || it.type === "num") && !it.retest);
    const easy = all.filter(it => (it.level || 2) <= 2);
    const take = Q.blocks.length === 3 && k === 0 ? 2 : 1;
    shuffle(easy.length >= take ? easy : all, 13 + k + Q.n).slice(0, take).forEach(it => out.push(it));
  }));
  return interleave(out);
}
const pretestMissed = () => S.pretest ? S.pretest.res.filter(r => r.s < .7).map(r => r.id) : [];
const blockMiss = b => pretestMissed().filter(id => ITEM[id] && b.ls.includes(ITEM[id].lesson)).length;
VIEWS.pretest = (step) => {
  if (S.pretest && step !== "again") {
    const res = S.pretest.res;
    view(`<div class="small"><a href="#plan">← Plan</a></div><h1>Pretest result</h1><p class="mute">Low stakes: it only tells each learning day where to spend its full time.</p>
    <div class="card"><table><tr><th>Day</th><th>Quarter</th><th>Pretest</th><th>Blocks with a miss</th></tr>${QUARTERS.map(Q => { const r = res.filter(x => ITEM[x.id] && QLES(Q.n).includes(ITEM[x.id].lesson)); const ok = r.filter(x => x.s >= .7).length; const bm = Q.blocks.map((b, k) => blockMiss(b) ? k + 1 : 0).filter(Boolean); return `<tr><td>${["Mon", "Tue", "Wed", "Thu"][Q.n - 1]}</td><td>${esc(Q.name)}</td><td>${ok}/${r.length}</td><td>${bm.length ? "block " + bm.join(", ") : "none"}</td></tr>`; }).join("")}</table>
    <p>Missed items come back first thing Monday and in each day's retrieval.</p><div class="row"><a class="btn p" href="#plan">Back to the plan</a><a class="btn" href="#pretest/again">Retake</a></div></div>`);
    return;
  }
  const list = pretestItems();
  view(`<div class="small"><a href="#plan">← Plan</a></div><h1>Pretest (20 minutes)</h1><div class="card"><p>${list.length} quick questions across the whole course, 4 per learning day. About 75 seconds each. Don't look anything up and don't worry about the score: a miss marks where a day needs its full time.</p><button class="btn p" id="ptgo">Start</button></div>`);
  $("#ptgo").onclick = () => startSession("pretest", list, { title: "Pretest" });
};
DONE.pretest = res => { S.pretest = { t: now(), res: res.map(r => ({ id: r.id, s: r.s })) }; save(); go("pretest"); };

/* focus block: the block's goal, its lessons, then practice on exactly those lessons */
function lessonCard(L) {
  return `<div class="card"><h2>${esc(L.title)}</h2><p><b>On the exam:</b> ${esc(L.summary)}</p><ol>${L.explain.map(c => `<li>${esc(c)}</li>`).join("")}</ol>
  ${L.example ? `<p><b>Worked example:</b> ${esc(L.example)}</p>` : ""}<p><b>Use it when:</b> ${esc(L.useWhen)}</p><p><b>Trap:</b> ${esc(L.trap)}</p></div>`;
}
function blockItems(b) {
  const n = b.mins >= 40 ? 5 : b.mins >= 35 ? 5 : 4;
  let list = pickSession(n, { lessons: b.ls, types: ["mcq", "num"], only: it => !it.retest });
  if (b.mins >= 40) list = list.concat(pickSession(1, { lessons: b.ls, types: ["short"], only: it => !it.retest && !seenIt(it) }));
  return list;
}
VIEWS.block = (q, k) => {
  const Q = QUARTERS[+q - 1]; const b = Q && Q.blocks[+k]; if (!b) return go("plan");
  b.ls.forEach(id => { S.lessons[id] = S.lessons[id] || { opened: now() }; }); save();
  const list = blockItems(b); const miss = blockMiss(b); const key = `block-${q}-${k}`;
  view(`<div class="small"><a href="#plan">← Plan</a></div><h1>Block ${+k + 1} of ${Q.blocks.length}: ${esc(Q.name)}</h1>
  <div class="banner"><b>Goal, ${b.mins} min:</b> ${esc(b.goal)}</div>
  ${miss ? `<p class="flag">You missed ${miss} pretest question${miss > 1 ? "s" : ""} here: give this block its full time.</p>` : ""}
  <p class="small mute">About half the time reading, half answering. Read each card once, then do the questions without scrolling back.</p>
  ${b.ls.filter(id => LES[id]).map(id => lessonCard(LES[id])).join("")}
  <div class="card"><p><b>Practice this block:</b> ${list.length} questions on these lessons${list.some(it => it.type === "short") ? ", the last one written and rubric-graded" : ""}.</p><button class="btn p" id="bgo">Start the questions</button>${setRec(key) ? ` <span class="tag ok">done ${setRec(key).ok}/${setRec(key).n}</span>` : ""}</div>`);
  $("#bgo").onclick = () => startSession("set", list, { title: `Block ${+k + 1}`, setKey: key });
};

/* question sets: retrieval at the start of a day, MCQs in the day-end test, recall before bed, Saturday's weakest items */
function setList(key) {
  const [kind, qs] = key.split("-"); const q = +qs;
  if (kind === "open" && q === 1) return { title: "Retry your pretest misses", list: interleave(pretestMissed().map(id => ITEM[id]).filter(Boolean)) };
  if (kind === "open") {
    const n = q === 2 ? 5 : 6; const ls = QBEFORE(q);
    let list = pickSession(n, { lessons: ls, types: ["mcq", "num"], only: it => seenIt(it) && !it.retest });
    if (list.length < n) list = list.concat(pickSession(n, { lessons: ls, types: ["mcq", "num"], only: it => !it.retest }).filter(it => !list.includes(it))).slice(0, n);
    return { title: `Retrieval: earlier days`, list };
  }
  if (kind === "test") {
    const nNew = q <= 2 ? 4 : 3;
    let fresh = pickSession(nNew, { lessons: QLES(q), types: ["mcq"], only: it => !seenIt(it) });
    if (fresh.length < nNew) fresh = fresh.concat(pickSession(nNew, { lessons: QLES(q), types: ["mcq"] }).filter(it => !fresh.includes(it))).slice(0, nNew);
    const old = q === 1 ? pretestMissed().map(id => ITEM[id]).filter(it => it && it.type === "mcq" && !QLES(1).includes(it.lesson)).slice(0, 2)
      : pickSession(2, { lessons: QBEFORE(q), types: ["mcq"] });
    return { title: "Day test: multiple choice", list: interleave(fresh.concat(old)) };
  }
  if (kind === "recall") {
    const recent = it => S.items[it.id] && S.items[it.id].hist.some(h => h.t > now() - 18 * 36e5);
    const pool = D.items.filter(it => QLES(q).includes(it.lesson) && (it.type === "mcq" || it.type === "num") && seenIt(it));
    const list = pool.filter(recent).sort((a, b) => (itemScore(a.id) || 0) - (itemScore(b.id) || 0)).slice(0, 8);
    return { title: "Recall before bed", list: list.length >= 4 ? list : pool.sort((a, b) => (itemScore(a.id) || 0) - (itemScore(b.id) || 0)).slice(0, 8) };
  }
  if (kind === "weak") {
    const pool = D.items.filter(it => (it.type === "mcq" || it.type === "num") && seenIt(it)).sort((a, b) => (itemScore(a.id) || 0) - (itemScore(b.id) || 0));
    return { title: "Your weakest items", list: interleave(pool.filter(it => (itemScore(it.id) || 0) < 1).slice(0, 15)) };
  }
  if (kind === "wr") {
    let list = pickSession(1, { types: ["short"], lessons: QLES(q), only: it => it.retest && !seenIt(it) });
    if (!list.length) list = pickSession(1, { types: ["short"], lessons: QLES(q) });
    return { title: "Written retest", list };
  }
  return { title: "", list: [] };
}
const SETNOTE = {
  open: q => q === 1 ? "Each question you missed in the pretest, again, cold." : "Questions from earlier days: the ones you missed or that are due come first.",
  test: q => `Multiple choice, ${q === 1 ? "today's lessons plus pretest misses" : "today's lessons mixed with earlier days"}. About a minute each, no going back.`,
  recall: () => "Today's questions again, the ones you missed first. Answer from memory, quickly.",
  weak: () => "Only questions you have already answered, weakest first. Nothing new.",
  wr: () => "One written mini-case, 10 points: write to about 1 minute per point, conclusion first. Type your predicted points before you read the model answer, then tick the rubric."
};
VIEWS.set = (key) => {
  const { title, list } = setList(key); const kind = key.split("-")[0]; const q = +key.split("-")[1];
  const r = setRec(key);
  view(`<div class="small"><a href="#plan">← Plan</a></div><h1>${esc(title)}</h1><div class="card"><p>${(SETNOTE[kind] || (() => ""))(q)}</p>
  ${list.length ? `<p><b>${list.length} question${list.length > 1 ? "s" : ""}.</b></p><button class="btn p" id="sgo">Start</button>` : `<p class="mute">${kind === "open" && q === 1 ? "No pretest misses to retry: go straight to block 1." : "Nothing to answer here yet: go to the next step."}</p><a class="btn" href="#plan">Back to the plan</a>`}${r ? ` <span class="tag ok">done ${r.ok}/${r.n}</span>` : ""}</div>`);
  const b = $("#sgo"); if (b) b.onclick = () => startSession("set", list, { title, setKey: key });
};
DONE.set = (res, s) => {
  setDone(s.setKey, res); const ok = res.filter(r => r.s >= .7).length;
  view(`<h1>${esc(s.title)}: ${ok}/${res.length}</h1><div class="card"><p>${ok === res.length ? "All right." : "Missed questions are in your mistake log and come back in the next retrieval."}</p><div class="row"><a class="btn p" href="#plan">Back to the plan</a></div></div>`);
};

/* the plan */
const FLIPCASE = id => ({ cases: () => [id], name: (caseOf(id) || { c: { title: id } }).c.title });
function stepLi(t, title, body, href, state, btn) {
  return `<div class="row"><span class="grow">${t ? `<span class="mute">${t}</span> · ` : ""}<b>${title}</b>${state && state.txt ? ` <span class="tag ${state.done ? "ok" : ""}">${esc(state.txt)}</span>` : ""}</span>${href ? `<a class="btn s p" href="${href}">${btn || "Start"}</a>` : ""}</div>${body ? `<div class="small">${body}</div>` : ""}`;
}
function timeline(start, parts) {
  let t = start; return parts.map(p => { const a = t; t += p.mins || 0; if (p.brk) return `<span class="mute small">${hmm(a)}-${hmm(t)} break</span>`; return stepLi(p.at || (p.mins ? `${hmm(a)}-${hmm(t)}` : ""), p.title, p.body, p.href, p.state, p.btn); });
}
const errState = () => { const rows = errorRows(); const done = rows.filter(r => (S.errlog || {})[r.q.id] && S.errlog[r.q.id].done).length; return rows.length ? { done: done === rows.length, txt: `${done}/${rows.length} rewritten` } : null; };
const errStep = (mins, which) => ({ mins, title: "Error log first", body: `${which}: for each question below 70%, write the conclusion and a two-sentence defence, then open the rubric lines you missed.`, href: "#errors", state: errState() });
function caseTest(ids, what) {
  const x = caseOf(D.mocks.flatMap(m => m.cases).find(c => c.questions.some(q => q.id === ids[0])).id); const qs = ids.map(id => MOCKQ.find(q => q.id === id));
  const pts = qs.reduce((a, q) => a + q.points, 0); const mins = scopeMins(x.m, ids); const whole = ids.length === x.c.questions.length;
  return { mins, title: `Day test, timed: ${esc(x.c.title)}`, body: `${what} ${qs.length} question${qs.length > 1 ? "s" : ""}, ${pts} pts, ${mins} min. Read the case once, conclusion first, every claim tied to a case number.`, href: whole ? `#redo/case/${x.c.id}` : `#redo/q/${ids.join(",")}`, state: qState(ids) };
}
function testTail(q, ids, what, nMcq, gradeMins, end, start) {
  const ct = caseTest(ids, what);
  const parts = [ct,
    { mins: nMcq + 1, title: "Day test: multiple choice", body: `${nMcq} questions, old and new mixed.`, href: `#set/test-${q}`, state: setTag(`test-${q}`) },
    { mins: gradeMins, title: "Grade the case", body: "Type your predicted points first, then tick only the rubric lines your answer does in words a marker could underline. Lost lines go to the error log.", href: ct.state && ct.state.txt === "submitted: grade it" ? `#mock/${caseOf(D.mocks.flatMap(m => m.cases).find(c => c.questions.some(z => z.id === ids[0])).id).m.id}/grade` : "", btn: "Grade", state: ct.state }];
  const used = parts.reduce((a, p) => a + p.mins, 0); const rest = end - start - used;
  if (rest >= 4) parts.push({ mins: rest, title: "Error log: today's lost lines", body: "Rewrite the conclusion for each question you just lost points on.", href: "#errors" });
  return parts;
}
function blocksParts(q, breaks) {
  const Q = QUARTERS[q - 1]; const out = [];
  Q.blocks.forEach((b, k) => {
    const miss = blockMiss(b);
    out.push({ mins: b.mins, title: `Block ${k + 1}: ${esc(b.goal)}`, body: `${b.ls.filter(id => LES[id]).map(id => esc(LES[id].title.split(":")[0])).join(" · ")}${miss ? ` <span class="flag">pretest miss: full time</span>` : ""}`, href: `#block/${q}/${k}`, state: setTag(`block-${q}-${k}`) });
    if (breaks[k]) out.push({ brk: true, mins: breaks[k] });
  });
  return out;
}
const bed = q => stepLi("Before bed", "Recall, 10 min", "Today's questions again from memory, misses first.", `#set/recall-${q}`, setTag(`recall-${q}`));
function learnDay(q, start, end, opener, breaks, test) {
  const a = timeline(start, opener); const t1 = start + opener.reduce((s, p) => s + (p.mins || 0), 0);
  const bp = blocksParts(q, breaks); const b = timeline(t1, bp); const t2 = t1 + bp.reduce((s, p) => s + (p.mins || 0), 0);
  return a.concat(b, timeline(t2, testTail(q, test.ids, test.what, test.n, test.grade, end, t2)), [bed(q)]);
}
function planDays() {
  const W = +S.settings.writeMin || 120; const fEnd = 13 * 60 + W;
  const pt = S.pretest ? { done: true, txt: `done ${S.pretest.res.filter(r => r.s >= .7).length}/${S.pretest.res.length}` } : null;
  const qname = q => QUARTERS[q - 1].name;
  return [
    { date: "2026-12-13", when: "20 minutes, any time", title: "Pretest", tasks: [
      stepLi("", "Pretest across the whole course", "16 quick questions, 4 per learning day. Low stakes: a miss marks where a day needs its full time. Nothing else today.", "#pretest", pt)] },
    { date: "2026-12-14", when: `${hm(9, 0)}-${hm(13, 0)}`, title: `Quarter 1: ${qname(1)}`, tasks: learnDay(1, 540, 780,
      [{ mins: 10, title: "Retrieval: retry your pretest misses", body: "Cold, no notes. The error log starts with today's test.", href: "#set/open-1", state: setTag("open-1") }],
      [5, 5, 10], { ids: ["C2q1", "C2q2", "C2q3"], what: "Unseen fictional case:", n: 6, grade: 20 }) },
    { date: "2026-12-15", when: `${hm(9, 0)}-${hm(13, 0)}`, title: `Quarter 2: ${qname(2)}`, tasks: learnDay(2, 540, 780,
      [errStep(10, "Monday's case"),
       { mins: 10, title: "One fact changed (quarter 1)", body: "The Monday question you lost most on, with one fact flipped: does your conclusion change, and which number decides it?", href: "#flips/C2/0/1", state: (S.flipAns && FLIPS.some(f => f.of.startsWith("C2") && S.flipAns[f.id] && S.flipAns[f.id].open)) ? { done: true, txt: "done" } : null },
       { mins: 5, title: "Retrieval questions (quarter 1)", body: "5 questions from Monday, misses first.", href: "#set/open-2", state: setTag("open-2") }],
      [5, 5, 5, 5], { ids: ["D2q1", "D2q2"], what: "Unseen fictional case, a quarter-1 question then a quarter-2 one:", n: 6, grade: 14 }) },
    { date: "2026-12-16", when: `${hm(11, 30)}-${hm(15, 30)}`, title: `Quarter 3: ${qname(3)}`, tasks: learnDay(3, 690, 930,
      [errStep(10, "Tuesday's case first, then Monday's"),
       { mins: 15, title: "Written retest (quarter 2)", body: "One new 10-point mini-case from Tuesday's lessons, rubric-graded, predicted points first.", href: "#set/wr-2", state: setTag("wr-2") },
       { mins: 10, title: "Retrieval questions (quarters 1-2)", body: "6 questions from Monday and Tuesday, misses first.", href: "#set/open-3", state: setTag("open-3") }],
      [5, 10, 5, 5], { ids: ["C1q1", "C1q3"], what: "Unseen Capsim case:", n: 5, grade: 10 }) },
    { date: "2026-12-17", when: `${hm(9, 0)}-${hm(13, 0)}`, title: `Quarter 4: ${qname(4)}`, tasks: learnDay(4, 540, 780,
      [errStep(10, "Wednesday's case first, then the rest"),
       { mins: 10, title: "One fact changed (quarter 3)", body: "The Capsim question you lost most on, with one fact flipped.", href: "#flips/C1/0/1", state: (S.flipAns && FLIPS.some(f => f.of.startsWith("C1") && S.flipAns[f.id] && S.flipAns[f.id].open)) ? { done: true, txt: "done" } : null },
       { mins: 12, title: "Written retest (quarter 1)", body: "One new 10-point mini-case from Monday's lessons, predicted points first.", href: "#set/wr-1", state: setTag("wr-1") },
       { mins: 8, title: "Retrieval questions (quarters 1-3)", body: "6 questions from earlier days, misses first.", href: "#set/open-4", state: setTag("open-4") }],
      [5, 5, 5], { ids: ["C3q1", "C3q2", "C3q3"], what: "Real-company case:", n: 5, grade: 15 }) },
    { date: "2026-12-18", when: `${hm(13, 0)}-${hmm(fEnd + 90)}`, title: "Mock B", tasks: timeline(780, [
      { mins: W, title: `Mock exam B, full and timed (${W} min)`, body: "3 unseen cases, 9 questions, 100 points. One sitting, phone in another room. If your mind drifts, write the question's decision word in the margin and restart from the conclusion.", href: "#mock", btn: "Open", state: (() => { const r = fullRuns("B").filter(x => x.total != null); return r.length ? { done: true, txt: `done ${r[r.length - 1].total}/100` } : null; })() },
      { mins: 30, title: "Grade mock B", body: "Predicted points first, then the rubric. Each tick saves.", href: "#mock/B/grade" },
      { mins: 60, title: "Error log, 1 hour", body: "Mock B's lost lines first, then the week's: conclusion plus a two-sentence defence, then the lines you missed, then a one-line rule for each line you missed twice.", href: "#errors", state: errState() }]) },
    { date: "2026-12-19", when: `${hm(9, 30)}-${hm(11, 0)}`, title: "Light recall, then the final", tasks: timeline(570, [
      { mins: 45, title: "Your weakest questions again", body: "Only questions you have already answered, weakest first. Nothing new.", href: "#set/weak", state: setTag("weak") },
      { mins: 45, title: "Skim the error log", body: "The rubric lines you missed, by area, and your one-line rules. Read only.", href: "#errors/skim" }])
      .concat([stepLi(hm(19, 0), "Final exam", `Pack: calculator, pen or dark pencil, student card. Check your own date, time and room.`, "", null)]) }
  ];
}
VIEWS.plan = () => {
  const P = planDays(); const td = today();
  view(`<h1>Plan: Sun 13 - Sat 19 Dec</h1><p class="mute">Sunday: a 20-minute pretest. Monday to Thursday: one quarter of the course a day, about 25 exam points each (Capsim on Wednesday). Each day opens with retrieval of earlier days (error log first), then focus blocks with one goal each, then a timed test in the exam's format. A short recall before bed. Friday: mock B, then the error log. Saturday morning: light recall only.</p>
  ${P.map(p => `<div class="card${p.date === td ? " today" : ""}"><h2>${new Date(p.date + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })} · ${esc(p.title)} <span class="small mute">${p.when}</span>${p.date === td ? ' <span class="tag ok">today</span>' : ""}</h2><ol class="plan">${p.tasks.map(t => `<li>${t}</li>`).join("")}</ol></div>`).join("")}`);
};

FLIPSETS.C2 = FLIPCASE("C2"); FLIPSETS.C1 = FLIPCASE("C1");

/* ---------- Static pages from data ---------- */
VIEWS.strategy = () => {
  const W = +S.settings.writeMin || 120; const b = budget();
  const rows = [10, 11, 12, 13, 14].map(p => `<tr><td>${p} pts</td><td>${Math.round(p * b.perPt)} min</td></tr>`).join("");
  view(`<h1>Exam strategy</h1>
  <div class="card"><h2>Your time</h2><p>Writing time set to <b>${W} min</b> (Settings). The announcement says "roughly one minute per point" for the standard 120 minutes. ${esc(D.exam.timeNote)}</p>
  <table><tr><th>Question worth</th><th>Your budget</th></tr>${rows}</table><p class="small mute">Budget = (writing time − ${b.read} min first read − ${Math.round(W * .05)} min final check) ÷ 100 points.</p></div>
  ${D.strategy.map(s => `<div class="card"><h2>${esc(s.h)}</h2><ul>${s.points.map(p => `<li>${esc(p.text)} ${p.source ? `<span class="small mute">(${esc(p.source)})</span>` : '<span class="tag inf">inferred</span>'}</li>`).join("")}</ul></div>`).join("")}
  <div class="card"><h2>One-page summary (night before)</h2><p class="small mute">Permitted in the exam: a calculator and a pen or dark pencil (announcement). No aid sheet is listed, so this page is for the night before, not the exam room.</p><button class="btn s noprint" onclick="window.print()">Print</button>
  ${D.areas.map(a => `<h3>${esc(a.name)}</h3><ul>${D.lessons.filter(l => l.areas[0] === a.id).map(l => `<li><b>${esc(l.title.split(":")[0])}:</b> ${esc(l.useWhen)}</li>`).join("")}</ul>`).join("")}</div>`);
};
VIEWS.emphasis = () => {
  const fromLessons = D.lessons.flatMap(l => (l.emphasis || []).map(e => Object.assign({ lesson: l }, e)));
  view(`<h1>What the professor flags</h1><div class="card"><h2>From the final exam announcement (4 Dec)</h2><ul>${D.emphasis.map(e => `<li>${esc(e.text)} <span class="small mute">(${esc(e.source)})</span></li>`).join("")}</ul></div>
  <div class="card"><h2>From the slides</h2><ul>${fromLessons.map(e => `<li>${esc(e.text)} <span class="small mute">(${esc(e.source)} · <a href="#learn/${e.lesson.id}">${esc(e.lesson.title.split(":")[0])}</a>)</span></li>`).join("")}</ul></div>`);
};
VIEWS.map = () => {
  const lectures = [...new Set(D.lessons.map(l => l.lecture))];
  view(`<h1>Topic map</h1>
  <div class="card"><h2>Exam areas and expected points</h2><p class="small mute">The six areas are the announcement's own list. The files give no points per area: the expected points below are <b>inferred</b> from the format (9 questions of 10-14 points, three per case; one Capsim case; every case ends in a recommendation).</p>
  <table><tr><th>Area</th><th>Exp. pts</th><th>Why (inferred)</th><th>Items</th></tr>${D.areas.map(a => `<tr><td><b>${esc(a.name)}</b><br><span class="small mute">${esc(a.desc)}</span></td><td>${a.points}</td><td class="small">${esc(a.why)}</td><td>${D.items.filter(i => i.area === a.id).length}</td></tr>`).join("")}</table></div>
  <div class="card"><h2>Every lecture → exam areas</h2><table><tr><th>Lecture deck</th><th>Lessons</th><th>Areas</th><th>Items</th></tr>${lectures.map(lec => { const ls = D.lessons.filter(l => l.lecture === lec); const its = D.items.filter(i => ls.some(l => l.id === i.lesson)); const ar = [...new Set(its.map(i => i.area))]; return `<tr><td>${esc(lec)}</td><td>${ls.map(l => `<a href="#learn/${l.id}">${esc(l.title.split(":")[0])}</a>`).join("<br>")}</td><td>${ar.map(a => `<span class="tag">${a}</span>`).join("")}</td><td>${its.length}</td></tr>`; }).join("")}</table></div>
  <div class="card"><h2>Past exams and practice questions</h2><ul>${D.practiceSources.map(p => `<li>${esc(p.text)} <span class="small mute">(${esc(p.source)})</span></li>`).join("")}</ul></div>
  <div class="card"><h2>Not covered by course files</h2><ul>${D.gaps.map(g => `<li>${esc(g)}</li>`).join("")}</ul></div>`);
};
VIEWS.settings = () => {
  view(`<h1>Settings</h1><div class="card">
  <label>Exam date <input id="sd" type="date" value="${esc(S.settings.examDate)}"></label>
  <label>Exam start time <input id="st" type="time" value="${esc(S.settings.examTime)}"></label>
  <label>Your writing time in minutes <input id="sw" type="number" min="60" max="300" value="${esc(S.settings.writeMin)}"></label>
  <p class="small mute">${esc(D.exam.timeNote)}</p>
  <label>Study minutes per day (plan) <input id="sm" type="number" min="15" max="600" value="${esc(S.settings.dayMin)}"></label>
  <div class="row" style="margin-top:10px"><button class="btn p" id="ss">Save</button></div></div>
  <div class="card"><h2>Progress</h2><p>${answerCount(S)} answers saved. Per day: ${esc(dayLine(S))}</p><p class="small mute">${File401.on ? "Saved in progress/progress.json in the app folder, and in this browser." : "Saved in this browser only."} Import adds the answers of an export to these; it replaces nothing. You can choose several files.</p><div class="row"><button class="btn" id="ex">Export progress</button><label class="btn">Import<input id="im" type="file" accept=".json" multiple style="display:none"></label><button class="btn" id="rs">Reset everything</button></div></div>`);
  $("#ss").onclick = () => { S.settings.examDate = $("#sd").value; S.settings.examTime = $("#st").value; S.settings.writeMin = +$("#sw").value; S.settings.dayMin = +$("#sm").value; save(); toast("Saved"); };
  $("#ex").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: "application/json" })); a.download = "comm401-progress-" + today() + "-" + new Date().toTimeString().slice(0, 8).replace(/:/g, "") + ".json"; a.click(); };
  $("#im").onchange = async e => { const n0 = answerCount(S); let bad = 0; for (const f of e.target.files) { try { mergeIn(parseProgress(await f.text()), true); } catch (err) { bad++; } } save(); toast(`${answerCount(S) - n0} answers added` + (bad ? `; ${bad} file(s) could not be read` : "")); route(); };
  $("#rs").onclick = () => { if (confirm("Delete all progress?" + (File401.on ? " (Earlier copies stay in progress/history.)" : ""))) { const { u, gone } = S; S = Object.assign(blank(), { u, gone }); save(); route(); } };
};

/* ---------- boot ---------- */
document.addEventListener("click", e => { const a = e.target.closest("[data-go]"); if (a) { e.preventDefault(); go(a.dataset.go); } });
if ("serviceWorker" in navigator && location.protocol.startsWith("http") && location.hostname !== "127.0.0.1") navigator.serviceWorker.register("sw.js").catch(() => {});
function parseProgress(txt) { const o = JSON.parse(txt); if (!o || typeof o.items !== "object" || !o.items) throw new Error("not a progress file"); Object.values(o.items).forEach(r => { if (!Array.isArray(r.hist)) throw new Error("not a progress file"); }); return parseState(txt); }
// Opened by double-click on index.html: say what this browser holds and hand it to the app that saves to a file.
function fileStrip() {
  if (location.protocol !== "file:") return;
  const d = document.createElement("div"); d.className = "card"; d.id = "filestrip"; d.style.cssText = "max-width:900px;margin:12px auto;border-left:4px solid #c0392b";
  d.innerHTML = `<p><b>This page saves in this browser only.</b> It holds ${answerCount(S)} answers. Per day: ${esc(dayLine(S))}</p><p class="small">To save in a file: 1. Double-click <b>Open COMM 401</b> in the app folder. 2. Press the button.</p><form method="post" action="http://127.0.0.1:8461/import" target="_blank"><input type="hidden" name="state"><button class="btn p" id="mv">Move these answers to the saved app</button></form>`;
  d.querySelector("form").onsubmit = e => { save(); e.target.elements.state.value = JSON.stringify(S); };
  document.querySelector("header").after(d);
}
async function takeIncoming() { // answers sent by the button above
  const name = new URLSearchParams(location.search).get("received"); if (!name || !File401.on) return;
  try { const r = await fetch("/api/" + encodeURIComponent(name)); if (!r.ok) throw new Error("read"); const o = parseProgress(await r.text()); history.replaceState(null, "", "/"); if (confirm(`Add these answers to your saved progress?\n\n${answerCount(o)} answers. ${dayLine(o)}`)) { const n0 = answerCount(S); mergeIn(o, true); save(); toast(`${answerCount(S) - n0} answers added`); } } catch (e) { toast("Those answers could not be read"); }
}
fileStrip();
File401.start().then(takeIncoming).then(() => route());
window.__app = { S: () => S, go, D, File401, mergeIn, parseState, save };
})();
