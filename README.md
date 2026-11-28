# VoiceNord

Hold a key, speak, release, and get clean, punctuated text. A self-hosted voice dictation app in the spirit of Wispr Flow. Whisper runs on your own machine, so your audio never leaves it.

![CI](https://github.com/<your-username>/voicenord/actions/workflows/ci.yml/badge.svg)

## How it works

```
Mic (MediaRecorder) → FastAPI /api/transcribe → faster-whisper (VAD + vocabulary biasing)
                    → cleanup pipeline → polished text in the browser
```

**Speech model.** `faster-whisper` runs OpenAI Whisper on CTranslate2 (int8 on CPU, float16 on GPU). Voice-activity detection removes silence, `condition_on_previous_text` is off to avoid repetition loops, and low-confidence noise segments are dropped. Your custom words are passed as the decoder's initial prompt so names and jargon come out right.

**Cleanup (`app/cleanup.py`).** Filler removal (um, uh), self-corrections ("scratch that", "no wait"), spoken commands ("new line", "question mark"), a longest-match custom dictionary, repeated-word fix, capitalisation and end punctuation. Pure functions with no ML dependency, covered by unit tests.

**Interface.** Hold-to-talk or tap-to-toggle, live frequency bars, clean versus as-spoken views, editable transcript, auto-copy, history, light and dark themes, full keyboard and screen-reader support. No external fonts or CDNs.

## Run

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                  # optional, then export the values
uvicorn app.main:app --reload
```

Open http://localhost:8000. The first start downloads the model. Microphone access needs `localhost` or HTTPS.

Docker: `docker build -t voicenord . && docker run -p 8000:8000 -v vn-models:/srv/models voicenord`

## Config

| Variable | Default | Notes |
|---|---|---|
| `VOICENORD_MODEL` | `small` | `tiny`, `base`, `small`, `medium`, `large-v3`; add `.en` for English-only |
| `VOICENORD_DEVICE` | `auto` | `cpu` or `cuda` |
| `VOICENORD_COMPUTE` | `int8` | `float16` on GPU |
| `VOICENORD_MAX_UPLOAD_MB` | `25` | Per recording |
| `VOICENORD_PRELOAD` | `1` | `0` loads the model on first request |

## API

`POST /api/transcribe` (multipart): `audio`, `language` (optional), `dictionary` (JSON `{"heard":"written"}`), `polish_text` (bool).
Returns `text`, `raw`, `language`, `language_probability`, `audio_seconds`, `latency_ms`.
`GET /api/health` returns status, model, device and whether the model is loaded.

## Test and benchmark

```bash
pip install -r requirements-dev.txt && pytest
python scripts/benchmark.py samples/ --models tiny base small   # WER and real-time factor
```

Put clips and matching reference transcripts in `samples/` (`a.wav` + `a.txt`). The benchmark reports word error rate on raw and cleaned output, so you can measure what the cleanup stage costs or gains.

## Roadmap
- Streaming partial transcripts over WebSocket
- LLM rewrite modes (formal, concise)
- Desktop client with a global hotkey that types into any app

## License
MIT

## Deploy without a server (Netlify, GitHub Pages)
The `static/` folder is a complete site. With no backend reachable, VoiceNord switches to in-browser Whisper (transformers.js, `whisper-base`, quantised, WASM). The model downloads once (about 80 MB) and is cached by the browser. `netlify.toml` already sets `publish = "static"`. Audio still never leaves your device. The Python backend remains the faster, more accurate option (`small` and larger models, vocabulary biasing).
