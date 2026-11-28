"""Speech-to-text wrapper around faster-whisper (CTranslate2 Whisper)."""
import threading
import time

from faster_whisper import WhisperModel

from . import config

_model: WhisperModel | None = None
_lock = threading.Lock()


def get_model() -> WhisperModel:
    global _model
    with _lock:
        if _model is None:
            _model = WhisperModel(
                config.MODEL_SIZE, device=config.DEVICE, compute_type=config.COMPUTE_TYPE
            )
        return _model


def is_loaded() -> bool:
    return _model is not None


def transcribe(path: str, language: str | None = None, vocabulary: list[str] | None = None) -> dict:
    """Transcribe an audio file. `vocabulary` biases decoding toward names and jargon."""
    started = time.perf_counter()
    segments, info = get_model().transcribe(
        path,
        language=language or None,
        beam_size=5,
        vad_filter=True,  # drops silence and the hallucinations Whisper makes on it
        vad_parameters={"min_silence_duration_ms": 400},
        condition_on_previous_text=False,  # stops repetition loops on long clips
        no_speech_threshold=0.6,
        initial_prompt=", ".join(vocabulary[:50]) if vocabulary else None,
    )
    kept = [
        s.text.strip()
        for s in segments
        if not (s.no_speech_prob > 0.6 and s.avg_logprob < -1.0)  # likely noise
    ]
    return {
        "text": " ".join(t for t in kept if t).strip(),
        "language": info.language,
        "language_probability": round(info.language_probability, 3),
        "audio_seconds": round(info.duration, 2),
        "latency_ms": int((time.perf_counter() - started) * 1000),
    }
