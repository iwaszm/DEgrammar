"""Shared file and text operations for the Reike commands."""

import hashlib
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile


CATEGORIES = ("Grammatik", "Redewendungen", "Umgangssprache", "Verben", "Wortschatz")
TRANSCRIPT_HEADING = "\n## Transkript\n\n"


def youtube(video_id):
    return f"https://www.youtube.com/watch?v={video_id}"


def markdown(text):
    return re.sub(r"([\\`*_{}\[\]<>|])", r"\\\1", text)


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read_json(path, default):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def write_text(path, text):
    data = text.encode("utf-8")
    if path.exists() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        temporary.write(data)
    try:
        os.replace(temporary.name, path)
    finally:
        Path(temporary.name).unlink(missing_ok=True)


def write_json(path, data):
    write_text(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def transcript_body(output, video):
    _, heading, text = (output / video["transcript"]).read_text(encoding="utf-8").partition(
        TRANSCRIPT_HEADING
    )
    if not heading:
        raise ValueError(f"Transkriptüberschrift fehlt: {video['transcript']}")
    return text.rstrip("\n")
