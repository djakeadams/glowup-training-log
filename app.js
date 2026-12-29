/* Glow Up Training Log — single-file tracker for coach-built programs.
   Data model (portable; same shape a future cloud/API version will use):
   state = { programs:{[id]:Program}, activeProgramId, logs:[SessionLog], weekly:{[weekKey]:Scoreboard}, draft:SessionLog|null }
   Program  = { id, name, start:"YYYY-MM-DD", weeks, deloadWeek, gates:[], days:[{ weekday:0-6, name, cardio?, rest?, blocks:[{type,title,rounds?,exercises:[Exercise]}] }] }
   Exercise = { name, sets, reps|repMin+repMax, rest, start, increment, perSide?, timed?, bodyweight?, note?, unitNote?, video? (YouTube URL or mp4) }
   Program may also carry videos:{[exerciseName]:url} so clips can be added without editing each day.
   SessionLog = { id, date, programId, dayName, week, startedAt, finishedAt, exercises:[{ name, blockType, target:{repMin,repMax}, sets:[{reps,weight,done}] }], notes }
*/
(() => {
const KEY = "gu_training_log_v1";
const $ = (s, el = document) => el.querySelector(s);
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === "class") n.className = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k === "html") n.innerHTML = v; else n.setAttribute(k, v); } for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(k)); return n; };
const fmtDate = (d) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const mondayOf = (iso) => { const d = new Date(iso + "T00:00:00"); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.toISOString().slice(0, 10); };
const e1rm = (w, r) => (!w || !r) ? 0 : (r === 1 ? w : w * (1 + r / 30));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

let state = load();
function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.programs) return s; } catch (e) {} return { programs: {}, activeProgramId: null, logs: [], weekly: {}, draft: null }; }
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast("Could not save — storage blocked"); } }
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("on"), 2200); }

// ---------- program helpers ----------
const program = () => state.programs[state.activeProgramId];
function weekOf(prog, iso) { if (!prog) return 1; const diff = Math.floor((new Date(iso + "T00:00:00") - new Date(prog.start + "T00:00:00")) / 864e5); return Math.max(1, Math.floor(diff / 7) + 1); }
function dayFor(prog, iso) { const wd = new Date(iso + "T00:00:00").getDay(); return prog.days.find(d => d.weekday === wd) || null; }
function targetReps(ex) { if (ex.repMin != null) return ex.repMin === ex.repMax ? String(ex.repMin) : ex.repMin + "–" + ex.repMax; return String(ex.reps ?? ""); }
function unitLabel(ex) { return ex.bodyweight ? "" : (ex.unitNote ? " lb " + ex.unitNote : " lb"); }

// last performance + suggestion
function lastPerf(name) { for (let i = state.logs.length - 1; i >= 0; i--) { const e = state.logs[i].exercises.find(x => x.name === name && x.sets.some(s => s.done)); if (e) return { date: state.logs[i].date, sets: e.sets.filter(s => s.done), target: e.target }; } return null; }
function suggest(ex) {
  if (ex.bodyweight || ex.timed) return null;
  const lp = lastPerf(ex.name);
  if (!lp) return { weight: ex.start ?? null, kind: "start", text: ex.start != null ? "Start at " + ex.start + unitLabel(ex) : "Pick a weight you can breathe through" };
  const w = Math.max(...lp.sets.map(s => +s.weight || 0));
  const working = lp.sets.filter(s => (+s.weight || 0) >= w - 0.01);
  const repMax = ex.repMax ?? ex.reps, repMin = ex.repMin ?? ex.reps;
  const plannedSets = ex.sets;
  if (typeof repMax === "number" && working.length >= plannedSets && working.every(s => +s.reps >= repMax)) return { weight: w + (ex.increment || 5), kind: "up", text: "All " + plannedSets + "×" + repMax + " hit last time → add " + (ex.increment || 5) + " lb → " + (w + (ex.increment || 5)) + unitLabel(ex) };
  if (typeof repMin === "number" && working.some(s => +s.reps < repMin)) return { weight: w, kind: "hold", text: "Missed the rep floor last time → hold " + w + unitLabel(ex) + " (drop 10% if it happens twice)" };
  return { weight: w, kind: "hold", text: "Hold " + w + unitLabel(ex) + " — add a rep" };
}

// ---------- draft session ----------
const CATS = { lift: "Lift", "golf-strength": "Golf Strength", "golf-mobility": "Golf Mobility", cardio: "Zone 2", rest: "Rest" };
function catOf(x) { return (x && x.category) || (x && x.cardio ? "cardio" : x && x.rest ? "rest" : "lift"); }
function catPill(c) { return el("span", { class: "pill " + ({ "golf-strength": "gold", "golf-mobility": "green", cardio: "teal", lift: "teal" }[c] || "") }, CATS[c] || c); }
function addonById(prog, id) { return (prog.addons || []).find(a => a.id === id) || null; }
function newDraft(prog, day, iso, opts = {}) {
  const wk = weekOf(prog, iso);
  const deload = prog.deloadWeek && wk === prog.deloadWeek;
  const exercises = [];
  let blocks = day.blocks.slice();
  const addon = opts.addon ? addonById(prog, opts.addon) : null;
  if (addon) { const wi = blocks.findIndex(b => b.type === "warmup"); const ab = addon.blocks.map(b => Object.assign({}, b, { title: addon.blocks.length > 1 ? addon.name.replace("Golf Mobility — ", "Mobility: ") + " — " + b.title : addon.name })); blocks = wi >= 0 ? [...blocks.slice(0, wi + 1), ...ab, ...blocks.slice(wi + 1)] : [...ab, ...blocks]; }
  for (const b of blocks) for (const ex of b.exercises) {
    let sets = ex.sets || 1; if (deload && b.type === "superset" && sets > 2) sets = 2;
    const sug = suggest(ex);
    exercises.push({ name: ex.name, blockType: b.type, blockTitle: b.title, target: { repMin: ex.repMin ?? ex.reps, repMax: ex.repMax ?? ex.reps, label: targetReps(ex) }, rest: ex.rest || null, timed: !!ex.timed, bodyweight: !!ex.bodyweight, perSide: !!ex.perSide, note: ex.note || "", unitNote: ex.unitNote || "", sets: Array.from({ length: sets }, () => ({ reps: "", weight: sug && sug.weight != null ? sug.weight : "", done: false })) });
  }
  return { id: uid(), date: iso, programId: prog.id, dayName: day.name + (addon ? " + " + addon.name.replace("Golf Mobility — ", "") : ""), category: catOf(day), week: wk, deload, startedAt: Date.now(), finishedAt: null, exercises, notes: "" };
}
function addonAsDay(a) { return { weekday: -1, name: a.name, category: a.category || "golf-mobility", minutes: a.minutes, blocks: a.blocks }; }

// ---------- settings ----------
state.settings = Object.assign({ sound: true, keepAwake: true }, state.settings || {});

// ---------- sound (Web Audio — unlocked on the first tap so iOS lets it play through earphones) ----------
let actx = null;
function unlockAudio() { try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) {} }
document.addEventListener("touchstart", unlockAudio, { passive: true }); document.addEventListener("click", unlockAudio);
function tone(freq, t0, dur, vol) { const o = actx.createOscillator(), g = actx.createGain(); o.type = "sine"; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.05); }
function ding() { if (!state.settings.sound) return; try { unlockAudio(); const t = actx.currentTime; tone(880, t, 0.18, 0.6); tone(1175, t + 0.22, 0.18, 0.6); tone(1568, t + 0.44, 0.35, 0.7); } catch (e) {} }
function countdownBlip() { if (!state.settings.sound) return; try { unlockAudio(); tone(660, actx.currentTime, 0.08, 0.3); } catch (e) {} }

// ---------- wake lock (keeps the screen on during a session so the timer and the ding can fire) ----------
let wakeLock = null;
async function keepAwake(on) { try { if (on && state.settings.keepAwake && "wakeLock" in navigator) { if (!wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); } } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (e) { wakeLock = null; } }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { if (state.draft) keepAwake(true); if (tInt) tick(); } });

// ---------- rest timer ----------
let tEnd = 0, tInt = null, lastBlip = -1;
function startTimer(sec) { if (!sec) return; tEnd = Date.now() + sec * 1000; lastBlip = -1; $("#timer").classList.remove("flash"); $("#timer").classList.add("on"); document.body.classList.add("timer-on"); clearInterval(tInt); tInt = setInterval(tick, 250); tick(); }
function tick() { const left = Math.max(0, Math.round((tEnd - Date.now()) / 1000)); $("#timerV").textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0"); if (left <= 3 && left > 0 && left !== lastBlip) { lastBlip = left; countdownBlip(); } if (left <= 0) { clearInterval(tInt); tInt = null; ding(); if (navigator.vibrate) navigator.vibrate([250, 100, 250, 100, 400]); $("#timerV").textContent = "GO"; $("#timer").classList.add("flash"); setTimeout(stopTimer, 4000); } }
function stopTimer() { clearInterval(tInt); tInt = null; $("#timer").classList.remove("on", "flash"); document.body.classList.remove("timer-on"); }
$("#timerAdd").onclick = () => { tEnd += 30000; if (!tInt) { tInt = setInterval(tick, 250); $("#timer").classList.remove("flash"); } tick(); };
$("#timerStop").onclick = stopTimer;

// ---------- exercise how-to clips ----------
function ytId(url) { const m = String(url || "").match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{6,})/); return m ? m[1] : null; }
function demoUrl(name) { const prog = program(); const ex = findProgramExercise(name); return (ex && ex.video) || (prog && prog.videos && prog.videos[name]) || null; }
function openDemo(name) {
  const url = demoUrl(name);
  if (!url) { window.open("https://www.youtube.com/results?search_query=" + encodeURIComponent(name + " exercise form"), "_blank"); return; }
  const id = ytId(url);
  const media = id ? el("iframe", { src: "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&playsinline=1&rel=0", allow: "autoplay; encrypted-media; picture-in-picture", allowfullscreen: "", frameborder: "0" }) : el("video", { src: url, controls: "", autoplay: "", playsinline: "", loop: "" });
  const close = () => overlay.remove();
  const overlay = el("div", { class: "overlay", onclick: (e) => { if (e.target === overlay) close(); } }, el("div", { class: "modal" }, el("div", { class: "row" }, el("b", {}, name), el("button", { class: "btn small secondary", onclick: close }, "Close")), el("div", { class: "media" }, media)));
  document.body.append(overlay);
}
function demoBtn(name) { return el("button", { class: "demo", onclick: (e) => { e.stopPropagation(); openDemo(name); } }, demoUrl(name) ? "▶ How-to" : "▶ Find demo"); }

// ---------- views ----------
let view = "today", progressEx = null, scoreWeek = null;
const V = $("#view");
function render() { V.innerHTML = ""; document.querySelectorAll("nav button").forEach(b => b.classList.toggle("active", b.dataset.v === view)); const prog = program(); $("#hSub").textContent = prog ? prog.name : "No program loaded"; $("#hWeek").textContent = prog ? "Week " + weekOf(prog, today()) + (prog.deloadWeek === weekOf(prog, today()) ? " · DELOAD" : "") : ""; ({ today: vToday, program: vProgram, history: vHistory, progress: vProgress, scoreboard: vScoreboard })[view](); window.scrollTo(0, 0); }
document.querySelectorAll("nav button").forEach(b => b.onclick = () => { view = b.dataset.v; render(); });

function vToday() {
  const prog = program();
  if (!prog) { V.append(el("div", { class: "empty" }, "No program loaded. Go to Program to load one.")); return; }
  if (state.draft) return vSession();
  const iso = today(); const day = dayFor(prog, iso);
  const card = el("div", { class: "card" }, el("h2", {}, fmtDate(iso)), el("h3", {}, day ? day.name : "No session scheduled"));
  if (day) card.querySelector("h3").append(" ", catPill(catOf(day)));
  if (day && !day.rest) {
    card.append(el("p", { class: "muted" }, summarize(day)));
    const dflt = day.addon ? addonById(prog, day.addon) : null;
    card.append(el("button", { class: "btn", onclick: () => { state.draft = newDraft(prog, day, iso, { addon: day.addon }); save(); render(); } }, dflt ? "Start session (+ " + dflt.name.replace("Golf Mobility — ", "") + ")" : "Start session"));
    const others = (prog.addons || []).filter(a => a.id !== day.addon);
    others.forEach(a => card.append(el("button", { class: "btn secondary small", style: "margin-top:8px;margin-right:6px", onclick: () => { state.draft = newDraft(prog, day, iso, { addon: a.id }); save(); render(); } }, "Start + " + a.name.replace("Golf Mobility — ", "") + " (" + a.minutes + " min)")));
    if (dflt) card.append(el("button", { class: "btn secondary small", style: "margin-top:8px", onclick: () => { state.draft = newDraft(prog, day, iso); save(); render(); } }, "Start without mobility"));
  } else card.append(el("p", { class: "muted" }, "Rest. Heat or sauna optional. Daily 8 still happens."));
  if (day && day.cardio) card.append(el("div", { class: "gate" }, "Zone 2 band: HR 110–125. Full sentences, nose breathing possible. Ceiling 130 until the BP review."));
  V.append(card);
  if (prog.gates && prog.gates.length) { const g = el("div", { class: "card" }, el("h2", {}, "Gates in force")); prog.gates.forEach(t => g.append(el("div", { class: "gate" }, t))); V.append(g); }
  const other = el("div", { class: "card" }, el("h2", {}, "Run a different session"));
  const groups = {}; prog.days.filter(d => !d.rest).forEach(d => { (groups[catOf(d)] = groups[catOf(d)] || []).push(d); });
  (prog.addons || []).forEach(a => { (groups["golf-mobility"] = groups["golf-mobility"] || []).push(addonAsDay(a)); });
  ["golf-strength", "lift", "golf-mobility", "cardio"].filter(c => groups[c]).forEach(c => {
    other.append(el("div", { class: "muted", style: "margin:10px 0 4px;font-size:11px;letter-spacing:.6px;text-transform:uppercase" }, CATS[c]));
    groups[c].forEach(d => other.append(el("button", { class: "btn secondary", style: "margin:4px 0;text-align:left", onclick: () => { state.draft = newDraft(prog, d, iso, { addon: d.addon }); save(); render(); } }, d.name + (d.addon ? "  (+ Daily 8)" : "") + (d.minutes ? "  · " + d.minutes + " min" : ""))));
  });
  other.append(el("p", { class: "muted", style: "font-size:12px;margin-top:8px" }, "Golf Strength counts as a lifting session. Mobility counts separately. Sub any day for any other — the log records what you actually did."));
  V.append(other);
  const wk = weekStats(mondayOf(iso));
  V.append(el("div", { class: "card" }, el("h2", {}, "This week"), el("div", { class: "grid2" }, stat(wk.lifts + " / 4", "Lifting (incl. golf strength)"), stat(wk.golfStrength + " / 2", "Golf strength"), stat(wk.mobility, "Golf mobility sessions"), stat(wk.zone2 + " min", "Zone 2 incl. cooldowns"))));
}
function summarize(day) { const f = day.blocks.find(b => b.type === "focus"); const ss = day.blocks.filter(b => b.type === "superset").length; return (f ? "Focus: " + f.exercises[0].name + " · " : "") + (ss ? ss + " supersets · " : "") + day.blocks.reduce((n, b) => n + b.exercises.length, 0) + " movements"; }
function stat(v, l) { return el("div", { class: "stat" }, el("div", { class: "v" }, String(v)), el("div", { class: "l" }, l)); }

function vSession() {
  const d = state.draft; keepAwake(true);
  V.append(el("div", { class: "card" }, el("div", { class: "row" }, el("div", {}, el("h2", {}, fmtDate(d.date) + " · Week " + d.week + (d.deload ? " · DELOAD (2 sets)" : "")), el("h3", {}, d.dayName)), el("button", { class: "btn small danger", onclick: () => { if (confirm("Discard this session?")) { state.draft = null; save(); stopTimer(); keepAwake(false); render(); } } }, "Discard"))));
  let lastBlock = null, wrap = null;
  d.exercises.forEach((ex, xi) => {
    if (ex.blockTitle !== lastBlock) { lastBlock = ex.blockTitle; wrap = el("div", { class: "block " + ex.blockType }); wrap.append(el("div", { class: "bt" }, el("span", {}, ex.blockTitle), el("span", {}, ex.blockType === "superset" ? "A → B, rest after B" : ""))); V.append(wrap); }
    const card = el("div", { class: "ex " + (ex.blockType === "superset" ? "ss" : "") });
    card.append(el("div", { class: "row" }, el("div", { class: "name" }, ex.name), demoBtn(ex.name)));
    card.append(el("div", { class: "target" }, ex.sets.length + " × " + ex.target.label + (ex.perSide ? " / side" : "") + (ex.rest ? " · rest " + ex.rest + " s" : "")));
    const lp = lastPerf(ex.name);
    if (lp) card.append(el("div", { class: "last" }, "Last (" + fmtDate(lp.date) + "): " + lp.sets.map(s => s.reps + (s.weight !== "" && s.weight != null ? "×" + s.weight : "")).join(", ")));
    const progEx = findProgramExercise(ex.name); const sug = progEx ? suggest(progEx) : null;
    if (sug && sug.kind !== "start") card.append(el("div", { class: "hint " + sug.kind }, sug.text));
    if (ex.note) card.append(el("div", { class: "note" }, ex.note));
    if (!ex.timed || ex.sets.length > 1) {
      const sets = el("div", { class: "sets" });
      if (!ex.bodyweight && !ex.timed) sets.append(el("div", { class: "set hdr" }, el("div", {}, "#"), el("div", {}, "Reps"), el("div", {}, "lb" + (ex.unitNote ? " " + ex.unitNote : "")), el("div", {}, "")));
      ex.sets.forEach((s, si) => {
        const reps = el("input", { type: "number", inputmode: "numeric", placeholder: ex.timed ? ex.target.label : String(ex.target.repMin ?? ""), value: s.reps, oninput: (e) => { s.reps = e.target.value; save(); } });
        const wt = (ex.bodyweight || ex.timed) ? el("div", { class: "n" }, ex.timed ? "timed" : "BW") : el("input", { type: "number", inputmode: "decimal", step: "2.5", placeholder: "lb", value: s.weight, oninput: (e) => { s.weight = e.target.value; save(); } });
        const done = el("button", { class: "done " + (s.done ? "on" : ""), onclick: () => { s.done = !s.done; if (s.done) { if (s.reps === "" && ex.target.repMin != null) s.reps = ex.target.repMin; if (s.weight === "" && sug && sug.weight != null && !ex.bodyweight) s.weight = sug.weight; if (ex.rest && (ex.blockType !== "superset" || isLastInSuperset(d, xi))) startTimer(ex.rest); } save(); render(); } }, s.done ? "✓" : "○");
        sets.append(el("div", { class: "set" }, el("div", { class: "n" }, String(si + 1)), reps, wt, done));
      });
      card.append(sets);
    } else {
      const s = ex.sets[0];
      card.append(el("button", { class: "btn secondary small", onclick: () => { s.done = !s.done; s.reps = ex.target.label; save(); render(); } }, s.done ? "✓ Done" : "Mark done"));
    }
    wrap.append(card);
  });
  const notes = el("textarea", { class: "f", placeholder: "Session notes — neck, BP, how it felt", oninput: (e) => { d.notes = e.target.value; save(); } }, d.notes || "");
  V.append(el("div", { class: "card" }, el("label", { class: "f" }, "Notes"), notes, el("div", { style: "height:10px" }), el("button", { class: "btn", onclick: finishSession }, "Finish session")));
}
function isLastInSuperset(d, xi) { const ex = d.exercises[xi]; const next = d.exercises[xi + 1]; return !next || next.blockTitle !== ex.blockTitle; }
function findProgramExercise(name) { const prog = program(); if (!prog) return null; for (const day of [...prog.days, ...(prog.addons || [])]) for (const b of day.blocks) for (const ex of b.exercises) if (ex.name === name) return ex; return null; }
function finishSession() {
  const d = state.draft; const doneCount = d.exercises.reduce((n, e) => n + e.sets.filter(s => s.done).length, 0);
  if (!doneCount && !confirm("Nothing marked done. Save anyway?")) return;
  d.finishedAt = Date.now(); const prs = countPRs(d); state.logs.push(d); state.logs.sort((a, b) => a.date.localeCompare(b.date) || a.startedAt - b.startedAt); state.draft = null; save(); stopTimer(); keepAwake(false);
  toast("Saved" + (prs ? " · " + prs + " PR" + (prs > 1 ? "s" : "") : "")); view = "history"; render();
}
function bestE1rm(name, beforeLog) { let best = 0; for (const l of state.logs) { if (beforeLog && l.id === beforeLog.id) continue; const e = l.exercises.find(x => x.name === name); if (!e) continue; for (const s of e.sets) if (s.done) best = Math.max(best, e1rm(+s.weight, +s.reps)); } return best; }
function countPRs(log) { let n = 0; for (const e of log.exercises) { if (e.bodyweight || e.timed) continue; const prev = bestE1rm(e.name, log); const now = Math.max(0, ...e.sets.filter(s => s.done).map(s => e1rm(+s.weight, +s.reps))); if (now > prev && prev > 0) n++; } return n; }

function vProgram() {
  const prog = program();
  const top = el("div", { class: "card" }, el("h2", {}, "Program"));
  if (prog) { top.append(el("h3", {}, prog.name), el("div", { class: "muted" }, "Starts " + fmtDate(prog.start) + " · " + prog.weeks + " weeks" + (prog.deloadWeek ? " · deload week " + prog.deloadWeek : ""))); }
  else top.append(el("p", { class: "muted" }, "Nothing loaded yet."));
  const sel = el("select", { class: "f", onchange: (e) => { state.activeProgramId = e.target.value; save(); render(); } });
  Object.values(state.programs).forEach(p => sel.append(el("option", { value: p.id, ...(p.id === state.activeProgramId ? { selected: "" } : {}) }, p.name)));
  if (Object.keys(state.programs).length > 1) top.append(el("label", { class: "f" }, "Active program"), sel);
  const fileIn = el("input", { type: "file", accept: ".json,.csv", style: "display:none", onchange: (e) => importProgramFile(e.target.files[0]) });
  top.append(el("div", { style: "height:10px" }), el("button", { class: "btn secondary", onclick: () => fileIn.click() }, "Import program (JSON or CSV)"), fileIn);
  top.append(el("div", { style: "height:8px" }), el("button", { class: "btn secondary", onclick: () => loadBundled(true) }, "Reload bundled programs (v4 + v3)"));
  V.append(top);
  if (prog) {
    if (prog.gates && prog.gates.length) { const g = el("div", { class: "card" }, el("h2", {}, "Gates")); prog.gates.forEach(t => g.append(el("div", { class: "gate" }, t))); V.append(g); }
    prog.days.forEach(day => {
      const c = el("div", { class: "card" }, el("h3", {}, ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day.weekday] + " — " + day.name + " ", catPill(catOf(day))));
      if (day.addon) c.append(el("div", { class: "muted", style: "font-size:12px" }, "Starts with the " + (addonById(prog, day.addon) || {}).name + " by default."));
      day.blocks.forEach(b => { c.append(el("div", { class: "muted", style: "margin-top:8px;text-transform:uppercase;font-size:11px;letter-spacing:.6px;color:" + (b.type === "focus" ? "var(--gold)" : "") }, b.title)); b.exercises.forEach(ex => c.append(el("div", { class: "row", style: "font-size:14px;padding:3px 0" }, el("div", {}, el("b", {}, ex.name), " · " + (ex.sets || 1) + " × " + targetReps(ex) + (ex.perSide ? "/side" : "") + (ex.start != null ? " · start " + ex.start + unitLabel(ex) : "") + (ex.rest ? " · rest " + ex.rest + "s" : "")), demoBtn(ex.name)))); });
      V.append(c);
    });
  }
  const st = el("div", { class: "card" }, el("h2", {}, "Settings"));
  const tog = (key, label, hint) => el("div", { class: "sb" }, el("div", {}, el("div", { class: "k" }, label), el("div", { class: "t" }, hint)), el("button", { class: "btn small " + (state.settings[key] ? "" : "secondary"), onclick: () => { state.settings[key] = !state.settings[key]; save(); render(); } }, state.settings[key] ? "On" : "Off"));
  st.append(tog("sound", "Rest timer sound", "Three-note ding through the speaker or earphones when rest ends; blips at 3-2-1."), tog("keepAwake", "Keep screen awake during a session", "Required for the timer and ding — iOS pauses web apps when the screen locks."), el("div", { style: "height:8px" }), el("button", { class: "btn secondary small", onclick: () => { unlockAudio(); ding(); } }, "Test sound"));
  V.append(st);
  if (prog && prog.addons && prog.addons.length) {
    prog.addons.forEach(a => { const c = el("div", { class: "card" }, el("h3", {}, a.name + " ", catPill(a.category || "golf-mobility")), el("div", { class: "muted" }, a.minutes + " min · run alone, or add to any session from the Today screen")); a.blocks.forEach(b => { c.append(el("div", { class: "muted", style: "margin-top:8px;text-transform:uppercase;font-size:11px;letter-spacing:.6px" }, b.title)); b.exercises.forEach(ex => c.append(el("div", { class: "row", style: "font-size:14px;padding:3px 0" }, el("div", {}, el("b", {}, ex.name), " · " + (ex.sets || 1) + " × " + targetReps(ex) + (ex.perSide ? "/side" : "")), demoBtn(ex.name)))); }); V.append(c); });
  }
  const data = el("div", { class: "card" }, el("h2", {}, "Backup"));
  const bIn = el("input", { type: "file", accept: ".json", style: "display:none", onchange: (e) => { const r = new FileReader(); r.onload = () => { try { const s = JSON.parse(r.result); if (!s.programs) throw 0; state = s; save(); toast("Backup restored"); render(); } catch (x) { toast("Not a valid backup file"); } }; r.readAsText(e.target.files[0]); } });
  data.append(el("button", { class: "btn secondary", onclick: () => download("glowup-training-backup-" + today() + ".json", JSON.stringify(state, null, 2)) }, "Export backup (JSON)"), el("div", { style: "height:8px" }), el("button", { class: "btn secondary", onclick: () => bIn.click() }, "Restore backup"), bIn, el("div", { style: "height:8px" }), el("button", { class: "btn secondary", onclick: () => download("glowup-training-log-" + today() + ".csv", logsToCsv()) }, "Export log (CSV)"), el("div", { style: "height:8px" }), el("button", { class: "btn danger", onclick: () => { if (confirm("Delete ALL logs and scoreboard data? Programs stay.")) { state.logs = []; state.weekly = {}; state.draft = null; save(); render(); } } }, "Clear history"));
  V.append(data);
  V.append(el("p", { class: "muted", style: "font-size:11px" }, "Educational coaching content only — not medical advice; not intended to diagnose, treat, cure, or prevent disease. Consult a licensed clinician before starting or changing any medication, supplement, or peptide protocol."));
}
function download(name, text) { const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/plain" })), download: name }); document.body.append(a); a.click(); a.remove(); }
function logsToCsv() { const rows = [["date", "session", "week", "exercise", "block", "set", "reps", "weight", "done"]]; for (const l of state.logs) l.exercises.forEach(e => e.sets.forEach((s, i) => rows.push([l.date, l.dayName, l.week, e.name, e.blockType, i + 1, s.reps, s.weight, s.done ? 1 : 0]))); return rows.map(r => r.map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"').join(",")).join("\n"); }

function vHistory() {
  if (!state.logs.length) { V.append(el("div", { class: "empty" }, "No sessions logged yet.")); return; }
  [...state.logs].reverse().forEach(l => {
    const c = el("div", { class: "card" });
    const head = el("div", { class: "row" }, el("div", {}, el("div", { class: "d" }, fmtDate(l.date) + " · Week " + l.week), el("h3", {}, l.dayName)), el("div", {}, catPill(logCat(l)), " ", el("span", { class: "pill teal" }, l.exercises.reduce((n, e) => n + e.sets.filter(s => s.done).length, 0) + " sets")));
    c.append(head);
    const body = el("div", { style: "display:none;margin-top:8px" });
    l.exercises.filter(e => e.sets.some(s => s.done)).forEach(e => body.append(el("div", { class: "hist" }, el("b", {}, e.name), el("div", { class: "muted" }, e.sets.filter(s => s.done).map(s => (s.reps || "✓") + (s.weight !== "" && s.weight != null && !e.bodyweight ? "×" + s.weight : "")).join("  ·  ")))));
    if (l.notes) body.append(el("div", { class: "muted", style: "margin-top:8px;font-style:italic" }, l.notes));
    body.append(el("div", { style: "height:8px" }), el("button", { class: "btn small danger", onclick: () => { if (confirm("Delete this session?")) { state.logs = state.logs.filter(x => x.id !== l.id); save(); render(); } } }, "Delete"));
    head.onclick = () => body.style.display = body.style.display === "none" ? "block" : "none";
    c.append(body); V.append(c);
  });
}

function vProgress() {
  const prog = program();
  const names = [...new Set([...(prog ? prog.days.flatMap(d => d.blocks.filter(b => b.type === "focus").flatMap(b => b.exercises.map(e => e.name))) : []), ...state.logs.flatMap(l => l.exercises.filter(e => !e.bodyweight && !e.timed && e.sets.some(s => s.done && +s.weight)).map(e => e.name))])];
  if (!names.length) { V.append(el("div", { class: "empty" }, "Log a session with weights to see progress.")); return; }
  if (!progressEx || !names.includes(progressEx)) progressEx = names[0];
  const tabs = el("div", { class: "tabs" }); names.forEach(n => tabs.append(el("button", { class: n === progressEx ? "active" : "", onclick: () => { progressEx = n; render(); } }, n)));
  V.append(tabs);
  const pts = []; for (const l of state.logs) { const e = l.exercises.find(x => x.name === progressEx); if (!e) continue; const done = e.sets.filter(s => s.done && +s.weight); if (!done.length) continue; const best = Math.max(...done.map(s => e1rm(+s.weight, +s.reps))); const top = Math.max(...done.map(s => +s.weight)); pts.push({ date: l.date, e1rm: best, top, vol: done.reduce((n, s) => n + (+s.reps || 0) * (+s.weight || 0), 0) }); }
  const c = el("div", { class: "card" }, el("h2", {}, progressEx));
  if (!pts.length) c.append(el("p", { class: "muted" }, "Not logged yet."));
  else {
    const last = pts[pts.length - 1], best = pts.reduce((a, b) => b.e1rm > a.e1rm ? b : a);
    c.append(el("div", { class: "grid2" }, stat(Math.round(last.top) + " lb", "Last top set"), stat(Math.round(best.e1rm) + " lb", "Best est. 1RM (" + fmtDate(best.date) + ")"), stat(Math.round(last.vol).toLocaleString() + " lb", "Last session volume"), stat(pts.length, "Sessions")));
    c.append(chart(pts.map(p => p.e1rm), pts.map(p => p.date)));
    c.append(el("div", { class: "muted", style: "font-size:11px" }, "Estimated 1RM trend (Epley). The line going up is the answer to 'am I accomplishing anything'."));
    const pe = findProgramExercise(progressEx); const sug = pe ? suggest(pe) : null; if (sug) c.append(el("div", { class: "hint " + sug.kind, style: "margin-top:8px" }, "Next session: " + sug.text));
  }
  V.append(c);
  const weeks = {}; for (const l of state.logs) { const k = mondayOf(l.date); weeks[k] = weeks[k] || { lifts: 0, sets: 0, vol: 0 }; if (!/zone 2|rest/i.test(l.dayName)) weeks[k].lifts++; for (const e of l.exercises) for (const s of e.sets) if (s.done) { weeks[k].sets++; weeks[k].vol += (+s.reps || 0) * (+s.weight || 0); } }
  const wk = el("div", { class: "card" }, el("h2", {}, "Weekly volume"));
  Object.keys(weeks).sort().reverse().forEach(k => wk.append(el("div", { class: "hist" }, el("b", {}, "Week of " + fmtDate(k)), el("div", { class: "muted" }, weeks[k].lifts + " lifting sessions · " + weeks[k].sets + " sets · " + Math.round(weeks[k].vol).toLocaleString() + " lb"))));
  V.append(wk);
}
function chart(vals, labels) {
  const W = 600, H = 160, P = 28; const min = Math.min(...vals) * 0.95, max = Math.max(...vals) * 1.05 || 1;
  const x = (i) => P + (vals.length === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (vals.length - 1)); const y = (v) => H - P - (v - min) / (max - min || 1) * (H - 2 * P);
  const path = vals.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("class", "chart");
  svg.innerHTML = '<line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '" stroke="#2a3040"/>' + '<path d="' + path + '" fill="none" stroke="#14a3a1" stroke-width="3" stroke-linejoin="round"/>' + vals.map((v, i) => '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="5" fill="#C9A24A"/><text x="' + x(i) + '" y="' + (y(v) - 10) + '" fill="#e8ecf2" font-size="12" text-anchor="middle">' + Math.round(v) + '</text>').join("") + (vals.length ? '<text x="' + P + '" y="' + (H - 8) + '" fill="#8d97a8" font-size="11">' + labels[0].slice(5) + '</text><text x="' + (W - P) + '" y="' + (H - 8) + '" fill="#8d97a8" font-size="11" text-anchor="end">' + labels[labels.length - 1].slice(5) + '</text>' : "");
  return svg;
}

// ---------- scoreboard ----------
const SB = [
  ["breakfast", "Breakfast by 8:45 AM", "days / 7", 7], ["calories", "Calories tracked", "days / 7", 7], ["water", "1 L water on waking", "days / 7", 7], ["neck", "Neck protocol (2×/day)", "sessions / 14", 14],
  ["bp", "BP readings this week", "e.g. 148/96, 142/92, 139/90", null], ["alcohol", "Alcohol (drinks)", "target ≤ 2", null], ["lightsOut", "Lights out (typical)", "target 10:45 PM", null], ["sleep", "Average sleep (h)", "target 7+", null],
  ["weight", "Weight, 7-day average (lb)", "target 180–182", null], ["waist", "Waist at navel (in)", "target < 36", null], ["zone2extra", "Zone 2 outside the gym (min)", "Wed + Sat walks", null],
  ["slBalance", "Single-leg balance, eyes closed (s) — best L / R", "TPI baseline 0–5 s · target 16 s", null], ["clubSpeed", "Clubhead speed (mph), best of 6", "Week 1 vs week 4", null]
];
function logCat(l) { return l.category || (/zone 2|mobility/i.test(l.dayName) ? "golf-mobility" : /rest/i.test(l.dayName) ? "rest" : "lift"); }
function weekStats(mon) { const end = addDays(mon, 6); const logs = state.logs.filter(l => l.date >= mon && l.date <= end); const lifts = logs.filter(l => ["lift", "golf-strength"].includes(logCat(l))).length; const golfStrength = logs.filter(l => logCat(l) === "golf-strength").length; const mobility = logs.filter(l => logCat(l) === "golf-mobility" || / \+ (Daily 8|Full 25)/.test(l.dayName)).length; let sets = 0, prs = 0; for (const l of logs) { for (const e of l.exercises) sets += e.sets.filter(s => s.done).length; prs += countPRs(l); } const sb = state.weekly[mon] || {}; const zone2 = lifts * 10 + (+sb.zone2extra || 0); return { lifts, golfStrength, mobility, sets, prs, zone2 }; }
function vScoreboard() {
  const mon = scoreWeek || mondayOf(today()); scoreWeek = mon; const sb = state.weekly[mon] = state.weekly[mon] || {}; const st = weekStats(mon);
  const head = el("div", { class: "card" }, el("div", { class: "row" }, el("button", { class: "btn small secondary", onclick: () => { scoreWeek = addDays(mon, -7); render(); } }, "‹"), el("div", { style: "text-align:center" }, el("h2", {}, "Week of"), el("h3", {}, fmtDate(mon))), el("button", { class: "btn small secondary", onclick: () => { scoreWeek = addDays(mon, 7); render(); } }, "›")));
  head.append(el("div", { class: "grid2", style: "margin-top:10px" }, stat(st.lifts + " / 4", "Lifting incl. golf strength (auto)"), stat(st.golfStrength + " / 2", "Golf strength (auto)"), stat(st.mobility + " / 6", "Golf mobility (auto)"), stat(st.zone2 + " / 150", "Zone 2 min (auto + walks)")));
  V.append(head);
  const c = el("div", { class: "card" }, el("h2", {}, "Log it"));
  SB.forEach(([k, label, hint, max]) => { const inp = el("input", { class: "f", type: max || /weight|waist|sleep|alcohol|zone2extra/.test(k) ? "number" : "text", inputmode: max ? "numeric" : "text", value: sb[k] ?? "", placeholder: max ? "0–" + max : "", oninput: (e) => { sb[k] = e.target.value; save(); } }); c.append(el("div", { class: "sb" }, el("div", {}, el("div", { class: "k" }, label), el("div", { class: "t" }, hint)), inp)); });
  const notes = el("textarea", { class: "f", placeholder: "What got in the way. What worked. Send this Sunday.", oninput: (e) => { sb.notes = e.target.value; save(); } }, sb.notes || "");
  c.append(el("label", { class: "f" }, "Weekly note"), notes, el("div", { style: "height:10px" }), el("button", { class: "btn", onclick: () => { download("glowup-week-" + mon + ".txt", weekReport(mon)); } }, "Export week report"));
  V.append(c);
}
function weekReport(mon) { const sb = state.weekly[mon] || {}; const st = weekStats(mon); const lines = ["Glow Up Training Log — week of " + fmtDate(mon), "Lifting sessions: " + st.lifts + "/4", "Zone 2 minutes: " + st.zone2, "Working sets: " + st.sets + " · PRs: " + st.prs]; SB.forEach(([k, label]) => lines.push(label + ": " + (sb[k] ?? "—"))); if (sb.notes) lines.push("", sb.notes); lines.push("", "Focus lifts:"); const prog = program(); if (prog) for (const d of prog.days) for (const b of d.blocks) if (b.type === "focus") for (const ex of b.exercises) { const lp = lastPerf(ex.name); lines.push("  " + ex.name + ": " + (lp ? lp.sets.map(s => s.reps + "×" + s.weight).join(", ") + " (" + lp.date + ")" : "not logged")); } return lines.join("\n"); }

// ---------- import ----------
function importProgramFile(file) { if (!file) return; const r = new FileReader(); r.onload = () => { try { const prog = /\.csv$/i.test(file.name) ? csvToProgram(r.result, file.name) : JSON.parse(r.result); if (!prog.days) throw new Error("no days"); if (!prog.id) prog.id = uid(); state.programs[prog.id] = prog; state.activeProgramId = prog.id; save(); toast("Loaded " + prog.name); render(); } catch (e) { toast("Could not read that file"); } }; r.readAsText(file); }
function csvToProgram(text, name) {
  const rows = parseCsv(text); const hdr = rows.shift().map(h => h.trim().toLowerCase()); const col = (r, n) => r[hdr.indexOf(n)] ?? "";
  const week1 = rows.filter(r => col(r, "week") === "1"); const start = week1.length ? col(week1[0], "date") : today();
  const dayMap = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 }; const days = {};
  for (const r of week1) {
    const wd = dayMap[col(r, "day").slice(0, 3).toLowerCase()]; if (wd == null) continue; const sess = col(r, "session"); if (/^rest$/i.test(sess)) continue;
    const d = days[wd] = days[wd] || { weekday: wd, name: sess.replace(/\s*\(\w+\)\s*$/, ""), cardio: /zone 2/i.test(sess), blocks: [] };
    const slot = col(r, "slot"); const type = /focus/i.test(slot) ? "focus" : /superset/i.test(slot) ? "superset" : /core/i.test(slot) ? "core" : /warm/i.test(slot) ? "warmup" : /cool/i.test(slot) ? "cooldown" : /cardio/i.test(slot) ? "cardio" : "mobility";
    let b = d.blocks[d.blocks.length - 1]; if (!b || b.title !== slot) { b = { type, title: slot, exercises: [] }; if (type === "superset") b.rounds = 3; d.blocks.push(b); }
    const reps = col(r, "reps"), note = col(r, "notes"); const ex = { name: col(r, "exercise"), sets: +col(r, "sets") || 1, note };
    const m = reps.match(/^(\d+)\s*[–-]\s*(\d+)/); if (m) { ex.repMin = +m[1]; ex.repMax = +m[2]; } else if (/min|s\b|sec/.test(reps)) { ex.reps = reps; ex.timed = true; } else { const n = parseInt(reps); ex.reps = isNaN(n) ? reps : n; if (!isNaN(n)) { ex.repMin = n; ex.repMax = n; } }
    if (/\/\s*(leg|side)/i.test(reps)) ex.perSide = true; const rest = parseInt(col(r, "rest")); if (!isNaN(rest)) ex.rest = rest;
    const sw = note.match(/start\s+(\d+(?:\.\d+)?)/i); if (sw) ex.start = +sw[1]; if (/bodyweight|band|plank|dead bug|crunch|rollout|lunge|chin tuck|back extension/i.test(ex.name + " " + note) && !sw) ex.bodyweight = true;
    b.exercises.push(ex);
  }
  const weeks = Math.max(1, ...rows.map(r => +col(r, "week") || 1));
  return { id: uid(), name: name.replace(/\.csv$/i, ""), start, weeks, deloadWeek: weeks >= 4 ? weeks : null, gates: [], days: Object.values(days).concat([{ weekday: 0, name: "Rest", rest: true, blocks: [{ type: "mobility", title: "Rest day", exercises: [{ name: "Rest", sets: 1, reps: "—", bodyweight: true }] }] }].filter(x => !days[0])) };
}
function parseCsv(t) { const out = []; let row = [], cur = "", q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; } else cur += c; } if (cur || row.length) { row.push(cur); out.push(row); } return out.filter(r => r.some(x => x !== "")); }
const BUNDLED = ["data/program_v4.json", "data/program_v3.json"];
async function loadBundled(force) { let first = true; for (const path of BUNDLED) { try { const res = await fetch(path, { cache: "no-store" }); if (!res.ok) continue; const prog = await res.json(); if (!state.programs[prog.id] || force) { state.programs[prog.id] = prog; if (first) state.activeProgramId = prog.id; save(); } first = false; } catch (e) {} } if (force) toast(state.activeProgramId ? "Programs reloaded" : "Could not load bundled programs"); render(); }

// ---------- boot ----------
if (!state.activeProgramId || !state.programs["winter2027-v4-golf"]) loadBundled(false); else render();
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
