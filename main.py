import json
import os
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.staticfiles import StaticFiles

from . import config, stt
from .cleanup import polish

STATIC = Path(__file__).resolve().parent.parent / "static"


@asynccontextmanager
async def lifespan(_: FastAPI):
    if config.PRELOAD:
        await run_in_threadpool(stt.get_model)  # load weights once at startup
    yield


app = FastAPI(title="VoiceNord", version="1.1.0", lifespan=lifespan)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "model": config.MODEL_SIZE,
        "device": config.DEVICE,
        "model_loaded": stt.is_loaded(),
    }


def parse_dictionary(raw: str) -> dict[str, str]:
    try:
        words = json.loads(raw)
    except ValueError:
        words = None
    if not isinstance(words, dict) or not all(
        isinstance(k, str) and isinstance(v, str) for k, v in words.items()
    ):
        raise HTTPException(400, "dictionary must be a JSON object of strings.")
    if len(words) > config.MAX_DICTIONARY_ENTRIES:
        raise HTTPException(400, f"dictionary is limited to {config.MAX_DICTIONARY_ENTRIES} entries.")
    return words


@app.post("/api/transcribe")
async def transcribe(
    audio: UploadFile = File(...),
    language: str = Form(""),
    dictionary: str = Form("{}"),
    polish_text: bool = Form(True),
):
    data = await audio.read()
    if not data:
        raise HTTPException(400, "Empty recording.")
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Recording is too large.")
    words = parse_dictionary(dictionary)

    suffix = Path(audio.filename or "clip.webm").suffix or ".webm"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        result = await run_in_threadpool(
            stt.transcribe, path, language or None, list(words.values())
        )
    except Exception as exc:  # decoder errors on corrupt or unsupported audio
        raise HTTPException(422, "Could not decode that audio.") from exc
    finally:
        os.unlink(path)

    result["raw"] = result["text"]
    result["text"] = polish(result["raw"], words) if polish_text else result["raw"]
    return result


# Registered last so /api/* routes win; html=True serves index.html at "/".
app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
