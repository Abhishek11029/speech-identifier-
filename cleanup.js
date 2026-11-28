// JavaScript port of app/cleanup.py so VoiceNord works with no backend.
const FILLERS = /\b(?:um+|uh+|er+m*|ah+|hmm+|mm+)\b[,.]?\s*/gi;
const CORRECTION = /\b(scratch that|no wait|actually no)\b[,.!]?\s*/i;
const COMMANDS = [
  [/\s*\bnew paragraph\b[.,]?\s*/gi, "\n\n"],
  [/\s*\bnew line\b[.,]?\s*/gi, "\n"],
  [/\s*\bquestion mark\b[.,]?/gi, "?"],
  [/\s*\bexclamation (?:mark|point)\b[.,]?/gi, "!"],
  [/\s*\bfull stop\b[.,]?/gi, "."],
];

function applyCorrections(text) {
  for (;;) {
    const m = CORRECTION.exec(text);
    if (!m) return text;
    const sentence = m[1].toLowerCase() === "scratch that";
    const bounds = sentence ? [".", "!", "?", "\n"] : [".", "!", "?", "\n", ","];
    let core = text.slice(0, m.index).trimEnd();
    while (core && (bounds.includes(core.at(-1)) || core.at(-1) === " ")) core = core.slice(0, -1);
    const cut = Math.max(...bounds.map((c) => core.lastIndexOf(c))) + 1;
    text = (core.slice(0, cut).trimEnd() + " " + text.slice(m.index + m[0].length)).trim();
  }
}

function applyDictionary(text, dict) {
  Object.keys(dict).sort((a, b) => b.length - a.length).forEach((src) => {
    const s = src.trim();
    if (s) text = text.replace(new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), () => dict[src]);
  });
  return text;
}

const fixSpacing = (t) => t
  .replace(/\b([A-Za-z']+)(\s+\1\b)+/gi, "$1")
  .replace(/[ \t]+/g, " ")
  .replace(/[ \t]*\n[ \t]*/g, "\n")
  .replace(/[ \t]+([,.!?;:])/g, "$1")
  .trim();

const capitalise = (t) => t.replace(/\bi\b/g, "I").replace(/(^|[.!?]\s+|\n)([a-z])/g, (_, a, b) => a + b.toUpperCase());
const endPunctuation = (t) => (t && !".!?…\"')".includes(t.at(-1)) ? t + "." : t);

export function polish(raw, dict = {}) {
  let t = raw.replace(FILLERS, "");
  t = applyCorrections(t);
  COMMANDS.forEach(([re, rep]) => { t = t.replace(re, rep); });
  t = capitalise(fixSpacing(t));
  return endPunctuation(applyDictionary(t, dict));
}
