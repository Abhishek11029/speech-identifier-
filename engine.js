// In-browser Whisper (transformers.js + ONNX/WASM). Used when no backend is reachable.
const CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";
const LANGS = { en: "english", hi: "hindi", te: "telugu", es: "spanish", fr: "french", de: "german" };
let asr = null, loading = null;

export function load(onProgress) {
  loading ??= import(CDN).then(({ pipeline }) =>
    pipeline("automatic-speech-recognition", "Xenova/whisper-base", {
      dtype: "q8", device: "wasm", progress_callback: onProgress,
    })).then((p) => (asr = p)).catch((e) => { loading = null; throw e; });
  return loading;
}

export async function transcribe(blob, lang, onProgress) {
  await load(onProgress);
  const ctx = new AudioContext({ sampleRate: 16000 });   // decodeAudioData resamples to 16 kHz
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  ctx.close();
  const opts = { task: "transcribe", chunk_length_s: 30, stride_length_s: 5 };
  if (lang && LANGS[lang]) opts.language = LANGS[lang];
  const out = await asr(buf.getChannelData(0), opts);
  return { text: out.text.trim(), seconds: buf.duration };
}
