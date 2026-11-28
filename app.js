import { polish } from "./cleanup.js";
const $ = (id) => document.getElementById(id);
const mic = $("mic"), out = $("out"), statusEl = $("status"), wave = $("wave");

const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let recorder, stream, audioCtx, analyser, rafId, chunks = [];
let held = false;        // true while the user still wants to record (fixes release-before-permission race)
let busy = false;
let view = "clean";      // "clean" | "raw"
let segments = [];       // [{clean, raw}] for the current session

const prefs = { lang: store.get("vn_lang", ""), mode: store.get("vn_mode", "hold"), autocopy: store.get("vn_autocopy", false),
  polish: store.get("vn_polish", true), dict: store.get("vn_dict", "") };

function setStatus(msg, err = false) { statusEl.textContent = msg; statusEl.classList.toggle("err", err); }
let toastTimer;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 1800); }

function parseDictionary() {
  const d = {};
  prefs.dict.split("\n").forEach((line) => {
    const i = line.indexOf("=");
    if (i > 0 && line.slice(0, i).trim()) d[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  });
  return d;
}

/* ---------- live visual ---------- */
function drawLive() {
  const g = wave.getContext("2d"), dpr = window.devicePixelRatio || 1;
  const w = wave.clientWidth, h = wave.clientHeight;
  if (wave.width !== w * dpr) { wave.width = w * dpr; wave.height = h * dpr; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const freq = new Uint8Array(analyser.frequencyBinCount), time = new Uint8Array(analyser.fftSize);
  const color = getComputedStyle(document.documentElement).getPropertyValue("--live").trim();
  const bars = 40, gap = 4, bw = (w - gap * (bars - 1)) / bars;
  (function frame() {
    analyser.getByteFrequencyData(freq); analyser.getByteTimeDomainData(time);
    let sum = 0; for (const v of time) sum += ((v - 128) / 128) ** 2;
    mic.style.setProperty("--level", Math.min(1, Math.sqrt(sum / time.length) * 5).toFixed(3));
    g.clearRect(0, 0, w, h); g.fillStyle = color;
    for (let i = 0; i < bars; i++) {
      const v = freq[Math.floor(Math.pow(i / bars, 1.6) * 90) + 2] / 255;
      const bh = Math.max(3, v * h), x = i * (bw + gap);
      g.beginPath(); g.roundRect(x, (h - bh) / 2, bw, bh, bw / 2); g.fill();
    }
    rafId = requestAnimationFrame(frame);
  })();
}

function clearLive() {
  cancelAnimationFrame(rafId);
  mic.style.setProperty("--level", 0);
  wave.getContext("2d").clearRect(0, 0, wave.width, wave.height);
}

/* ---------- recording ---------- */
function pickMime() {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
}

async function start() {
  if (busy || (recorder && recorder.state === "recording")) return;
  held = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    held = false;
    return setStatus("Microphone blocked. Allow access from the address bar, then try again.", true);
  }
  if (!held) { stream.getTracks().forEach((t) => t.stop()); return; } // released before permission resolved
  chunks = [];
  const mime = pickMime();
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = send;
  recorder.start();
  audioCtx = new AudioContext();
  analyser = audioCtx.createAnalyser(); analyser.fftSize = 512; analyser.smoothingTimeConstant = .75;
  audioCtx.createMediaStreamSource(stream).connect(analyser);
  drawLive();
  mic.classList.add("live"); mic.setAttribute("aria-pressed", "true"); mic.setAttribute("aria-label", "Listening. Release to finish");
  setStatus(prefs.mode === "hold" ? "Listening. Let go when you're done." : "Listening. Tap again to finish.");
}

function stop() {
  held = false;
  if (!recorder || recorder.state !== "recording") return;
  recorder.stop();
  stream.getTracks().forEach((t) => t.stop());
  clearLive(); audioCtx.close();
  busy = true;
  mic.classList.replace("live", "busy"); mic.setAttribute("aria-pressed", "false");
  setStatus("Transcribing…");
}

function idle() {
  busy = false;
  mic.classList.remove("busy", "live");
  mic.setAttribute("aria-label", prefs.mode === "hold" ? "Hold to talk" : "Tap to talk");
}

let local = false;

async function transcribeRemote(blob, ext) {
  const form = new FormData();
  form.append("audio", blob, `clip.${ext}`);
  form.append("language", prefs.lang);
  form.append("dictionary", JSON.stringify(parseDictionary()));
  form.append("polish_text", prefs.polish);
  const res = await fetch("/api/transcribe", { method: "POST", body: form });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || res.statusText);
  return res.json();
}

function onModelProgress(p) {
  if (p.status === "progress" && p.progress != null) setStatus(`Downloading speech model, one time only: ${Math.round(p.progress)}%`);
  else if (p.status === "ready") setStatus("Speech model ready. Hold to talk.");
}

async function transcribeLocal(blob) {
  const t0 = performance.now();
  const { transcribe } = await import("./engine.js");
  const { text, seconds } = await transcribe(blob, prefs.lang, onModelProgress);
  return { raw: text, text: prefs.polish ? polish(text, parseDictionary()) : text,
    language: prefs.lang || "auto", audio_seconds: seconds.toFixed(1), latency_ms: Math.round(performance.now() - t0) };
}

async function send() {
  const type = recorder.mimeType || "audio/webm";
  const blob = new Blob(chunks, { type });
  if (blob.size < 2000) { idle(); return setStatus("That was too short. Hold the button while you speak.", true); }
  const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
  try {
    const r = local ? await transcribeLocal(blob) : await transcribeRemote(blob, ext);
    if (!r.text) { idle(); return setStatus("No speech detected. Try again closer to the mic.", true); }
    segments.push({ clean: r.text, raw: r.raw });
    render();
    $("meta").textContent = `${r.audio_seconds}s audio, ${r.latency_ms} ms, ${r.language}`;
    const h = [{ text: r.text, at: Date.now() }, ...store.get("vn_history", [])].slice(0, 20);
    store.set("vn_history", h); renderHistory();
    if (prefs.autocopy) await copy(true);
    setStatus("Done. Keep talking to add more.");
  } catch (e) {
    setStatus(`Transcription failed: ${e.message}`, true);
  }
  idle();
}

/* ---------- transcript ---------- */
function render() {
  out.value = segments.map((s) => s[view]).join(view === "clean" ? "\n" : " ");
  updateCount();
}
function updateCount() {
  const n = out.value.trim() ? out.value.trim().split(/\s+/).length : 0;
  $("count").textContent = `${n} ${n === 1 ? "word" : "words"}`;
}
async function copy(quiet) {
  if (!out.value) return;
  try { await navigator.clipboard.writeText(out.value); toast("Copied"); }
  catch { out.select(); if (!quiet) toast("Press Ctrl+C to copy"); }
}
function setView(v) {
  view = v;
  $("tabClean").setAttribute("aria-selected", v === "clean");
  $("tabRaw").setAttribute("aria-selected", v === "raw");
  render();
}

function renderHistory() {
  const box = $("history"), h = store.get("vn_history", []);
  box.innerHTML = "";
  if (!h.length) { box.innerHTML = '<span class="empty">Nothing yet. Your last 20 dictations show up here.</span>'; return; }
  h.forEach((e) => {
    const d = document.createElement("div"); d.className = "item"; d.tabIndex = 0; d.setAttribute("role", "button");
    const p = document.createElement("p"); p.textContent = e.text;
    const t = document.createElement("time"); t.textContent = new Date(e.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    d.append(p, t);
    const load = () => { segments = [{ clean: e.text, raw: e.text }]; setView("clean"); };
    d.onclick = load; d.onkeydown = (ev) => ev.key === "Enter" && load();
    box.appendChild(d);
  });
}

/* ---------- input handling ---------- */
const typing = () => /TEXTAREA|SELECT|INPUT/.test(document.activeElement.tagName) || $("settings").open;

mic.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  if (prefs.mode === "toggle" && recorder?.state === "recording") return stop();
  start();
});
["pointerup", "pointercancel"].forEach((ev) => mic.addEventListener(ev, () => prefs.mode === "hold" && stop()));
window.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.repeat || typing()) return;
  e.preventDefault();
  if (prefs.mode === "toggle" && recorder?.state === "recording") return stop();
  start();
});
window.addEventListener("keyup", (e) => { if (e.code === "Space" && prefs.mode === "hold") stop(); });
window.addEventListener("blur", () => prefs.mode === "hold" && stop());

$("copy").onclick = () => copy(false);
$("clear").onclick = () => { segments = []; out.value = ""; $("meta").textContent = ""; updateCount(); };
$("clearHistory").onclick = () => { store.set("vn_history", []); renderHistory(); };
$("tabClean").onclick = () => setView("clean");
$("tabRaw").onclick = () => setView("raw");
out.addEventListener("input", () => { segments = out.value ? [{ clean: out.value, raw: out.value }] : []; updateCount(); });

/* ---------- settings, theme, health ---------- */
const dlg = $("settings");
$("openSettings").onclick = () => dlg.showModal();
dlg.addEventListener("click", (e) => e.target === dlg && dlg.close());
$("lang").value = prefs.lang; $("mode").value = prefs.mode; $("autocopy").checked = prefs.autocopy;
$("polish").checked = prefs.polish; $("dict").value = prefs.dict;
const bind = (id, key, prop = "value") => $(id).addEventListener("change", () => { prefs[key] = $(id)[prop]; store.set("vn_" + key, prefs[key]); idle(); });
bind("lang", "lang"); bind("mode", "mode"); bind("autocopy", "autocopy", "checked"); bind("polish", "polish", "checked");
$("dict").addEventListener("input", () => { prefs.dict = $("dict").value; store.set("vn_dict", prefs.dict); });

const root = document.documentElement;
root.dataset.theme = store.get("vn_theme", matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
$("theme").onclick = () => { root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; store.set("vn_theme", root.dataset.theme); };

async function checkHealth() {
  const pill = $("health");
  try {
    const res = await fetch("/api/health");
    if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) throw new Error("no backend");
    const h = await res.json(); local = false;
    pill.textContent = `${h.model}: ${h.model_loaded ? "ready" : "loading"}`; pill.className = "pill ok";
  } catch {
    if (!local) {
      local = true; pill.textContent = "In-browser Whisper"; pill.className = "pill ok";
      setStatus("Loading speech model in your browser (one-time download, about 80 MB)…");
      import("./engine.js").then((m) => m.load(onModelProgress)).catch(() => setStatus("Could not load the speech model. Check your connection and reload.", true));
    }
  }
}
checkHealth(); setInterval(checkHealth, 15000);
idle(); renderHistory(); updateCount();
