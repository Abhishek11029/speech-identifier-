"""Turns raw speech-to-text output into text you'd actually send.

Pipeline: fillers -> self-corrections -> spoken commands -> custom
dictionary -> repeated words -> spacing -> capitalisation -> end punctuation.
Pure functions, no ML dependencies, fully unit-tested.
"""
import re

FILLERS = re.compile(r"\b(?:um+|uh+|er+m*|ah+|hmm+|mm+)\b[,.]?\s*", re.I)

CORRECTION = re.compile(r"\b(scratch that|no wait|actually no)\b[,.!]?\s*", re.I)

COMMANDS = [
    (re.compile(r"\s*\bnew paragraph\b[.,]?\s*", re.I), "\n\n"),
    (re.compile(r"\s*\bnew line\b[.,]?\s*", re.I), "\n"),
    (re.compile(r"\s*\bquestion mark\b[.,]?", re.I), "?"),
    (re.compile(r"\s*\bexclamation (?:mark|point)\b[.,]?", re.I), "!"),
    (re.compile(r"\s*\bfull stop\b[.,]?", re.I), "."),
]


def remove_fillers(text: str) -> str:
    return FILLERS.sub("", text)


def apply_corrections(text: str) -> str:
    """'scratch that' drops the previous sentence; 'no wait' / 'actually no'
    drop the previous clause."""
    while True:
        m = CORRECTION.search(text)
        if not m:
            return text
        boundaries = ".!?\n" if m.group(1).lower() == "scratch that" else ".!?\n,"
        core = text[: m.start()].rstrip().rstrip(boundaries + " ")
        cut = max(core.rfind(c) for c in boundaries) + 1
        text = (core[:cut].rstrip() + " " + text[m.end():]).strip()


def apply_commands(text: str) -> str:
    for pattern, replacement in COMMANDS:
        text = pattern.sub(replacement, text)
    return text


def apply_dictionary(text: str, dictionary: dict[str, str]) -> str:
    # Longest phrases first so "fast api server" wins over "fast api".
    for src in sorted(dictionary, key=len, reverse=True):
        if src.strip():
            text = re.sub(
                rf"\b{re.escape(src.strip())}\b", lambda _, d=dictionary[src]: d, text, flags=re.I
            )
    return text


def fix_spacing(text: str) -> str:
    text = re.sub(r"\b([A-Za-z']+)(\s+\1\b)+", r"\1", text, flags=re.I)  # "the the" -> "the"
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"[ \t]*\n[ \t]*", "\n", text)
    text = re.sub(r"[ \t]+([,.!?;:])", r"\1", text)
    return text.strip()


def capitalise(text: str) -> str:
    text = re.sub(r"\bi\b", "I", text)
    return re.sub(r"(^|[.!?]\s+|\n)([a-z])", lambda m: m.group(1) + m.group(2).upper(), text)


def end_punctuation(text: str) -> str:
    if text and text[-1] not in ".!?…\"')":
        return text + "."
    return text


def polish(raw: str, dictionary: dict[str, str] | None = None) -> str:
    text = remove_fillers(raw)
    text = apply_corrections(text)
    text = apply_commands(text)
    text = fix_spacing(text)
    text = capitalise(text)
    text = apply_dictionary(text, dictionary or {})  # last, so your casing is final
    return end_punctuation(text)
