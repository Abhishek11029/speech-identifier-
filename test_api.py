import pytest
from fastapi.testclient import TestClient

from app import main, stt


@pytest.fixture
def client(monkeypatch):
    fake = {"text": "um hello world", "language": "en", "language_probability": 0.99,
            "audio_seconds": 1.2, "latency_ms": 42}
    monkeypatch.setattr(stt, "transcribe", lambda *a, **k: dict(fake))
    return TestClient(main.app)  # no `with`: skips model-loading lifespan


def post(client, **form):
    return client.post("/api/transcribe", files={"audio": ("clip.webm", b"x" * 100)}, data=form)


def test_health(client):
    assert client.get("/api/health").json()["status"] == "ok"


def test_transcribe_polishes(client):
    body = post(client).json()
    assert body["raw"] == "um hello world" and body["text"] == "Hello world."


def test_polish_can_be_disabled(client):
    assert post(client, polish_text="false").json()["text"] == "um hello world"


def test_rejects_bad_dictionary(client):
    assert post(client, dictionary="[1]").status_code == 400
    assert post(client, dictionary='{"a": 1}').status_code == 400


def test_rejects_empty_upload(client):
    r = client.post("/api/transcribe", files={"audio": ("clip.webm", b"")})
    assert r.status_code == 400


def test_serves_index(client):
    assert "VoiceNord" in client.get("/").text
