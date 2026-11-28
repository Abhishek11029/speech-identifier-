"""Word error rate (WER) and speed benchmark across Whisper model sizes.

Usage:  python scripts/benchmark.py samples/ --models tiny base small
Layout: samples/foo.wav + samples/foo.txt (reference transcript), one pair per clip.
Reports WER on raw output and on VoiceNord's cleaned output, plus real-time factor.
"""
import argparse
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


def words(s: str) -> list[str]:
    return re.sub(r"[^\w\s']", " ", s.lower()).split()


def wer(ref: list[str], hyp: list[str]) -> float:
    prev = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        cur = [i]
        for j, h in enumerate(hyp, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r != h)))
        prev = cur
    return prev[-1] / max(len(ref), 1)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=Path)
    ap.add_argument("--models", nargs="+", default=["base", "small"])
    ap.add_argument("--language", default=None)
    args = ap.parse_args()

    from faster_whisper import WhisperModel
    from app.cleanup import polish

    clips = sorted(p for p in args.folder.iterdir() if p.suffix in {".wav", ".mp3", ".m4a", ".webm", ".flac"})
    print(f"{'model':<10}{'WER raw':>9}{'WER clean':>11}{'RTF':>7}")
    for name in args.models:
        model = WhisperModel(name, compute_type="int8")
        raw_err = clean_err = n = audio = elapsed = 0.0
        for clip in clips:
            ref_file = clip.with_suffix(".txt")
            if not ref_file.exists():
                continue
            ref = words(ref_file.read_text())
            t0 = time.perf_counter()
            segs, info = model.transcribe(str(clip), language=args.language, vad_filter=True, beam_size=5)
            raw = " ".join(s.text.strip() for s in segs)
            elapsed += time.perf_counter() - t0
            audio += info.duration
            raw_err += wer(ref, words(raw)) * len(ref)
            clean_err += wer(ref, words(polish(raw))) * len(ref)
            n += len(ref)
        print(f"{name:<10}{raw_err / n:>9.1%}{clean_err / n:>11.1%}{elapsed / audio:>7.2f}")


if __name__ == "__main__":
    main()
