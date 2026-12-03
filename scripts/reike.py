"""Build the local Reike knowledge base from German SRT files."""

import argparse
from contextlib import contextmanager
import os
from pathlib import Path
import re
import sys
from reike_cards import extract_cards, render_cards
from reike_wortschatz import DEFAULT_DESTINATION, DEFAULT_MAPPING, export_wortschatz
from reike_support import (
    CATEGORIES, TRANSCRIPT_HEADING, digest, markdown, read_json,
    transcript_body, write_json, write_text, youtube,
)


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path(r"D:\e\codex\X\video\Reike")
DEFAULT_OUTPUT = ROOT / "knowledge" / "reike"
VIDEO_ID = r"[A-Za-z0-9_-]{11}"
FILENAME = re.compile(
    rf"^\d+ - (?P<title>.+) \[(?P<id>{VIDEO_ID})\]\.de(?:-de)?\.srt$", re.I
)
TIMESTAMP = r"\d{2}:\d{2}:\d{2}[,.]\d{3}"
CUE = re.compile(rf"(?m)^\d+[ \t]*\n{TIMESTAMP}[ \t]+-->[ \t]+{TIMESTAMP}[^\n]*\n")
END_SENTENCE = re.compile(r"""[.!?…][»“”„"')\]]*$""")


@contextmanager
def output_lock(output):
    output.mkdir(parents=True, exist_ok=True)
    # The OS releases the lock even if the process is interrupted.
    with (output / ".lock").open("a+b") as lock:
        lock.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise ValueError(f"Wissensbasis wird gerade verwendet: {output}") from error
        yield


def clean_subtitle(text):
    cues = list(CUE.finditer(text))
    if not cues or text[:cues[0].start()].strip():
        raise ValueError("Keine gültigen SRT-Blöcke am Anfang gefunden")
    paragraphs = []
    current = ""
    for cue, following in zip(cues, [*cues[1:], None]):
        end = following.start() if following else len(text)
        body = text[cue.end():end].strip()
        if not body or re.search(rf"{TIMESTAMP}\s*-->", body):
            raise ValueError(f"Unvollständiger oder ungültiger Block bei {cue.group().splitlines()[0]}")
        parts = re.split(r"\n[ \t]*\n", body)
        for index, part in enumerate(parts):
            part = re.sub(r"</?(?:b|i|u|font)\b[^>]*>", "", part, flags=re.I)
            part = " ".join(part.replace(r"\h", " ").split())
            if not part:
                continue
            if current and (index or (len(current) >= 450 and END_SENTENCE.search(current))):
                paragraphs.append(current)
                current = ""
            current = f"{current} {part}" if current else part
    if current:
        paragraphs.append(current)
    if not paragraphs:
        raise ValueError("Leeres Transkript")
    return "\n\n".join(paragraphs)


def transcript_page(video, body):
    lines = [
        f"# {markdown(video['title'])}", "",
        f"- [YouTube]({video['url']}) · `{video['id']}`",
    ]
    for source in video["sources"]:
        category = source["category"]
        label = f"[{category}]({source['playlist']})" if source["playlist"] else category
        lines.append(f"- {label} · {markdown(source['path'])}")
    return "\n".join(lines) + "\n" + TRANSCRIPT_HEADING + body + "\n"


def scan_source(root):
    groups = {}
    issues = []
    files = sorted(path for path in root.rglob("*") if path.is_file() and path.suffix.lower() == ".srt")
    if not files:
        raise ValueError(f"Keine SRT-Dateien gefunden: {root}")
    playlists = {}
    for category in CATEGORIES:
        command = root / category / "download-command.txt"
        contents = command.read_text(encoding="utf-8-sig") if command.is_file() else ""
        match = re.search(r"[?&]list=([A-Za-z0-9_-]+)", contents)
        playlists[category] = f"https://www.youtube.com/playlist?list={match[1]}" if match else None

    for path in files:
        relative = path.relative_to(root)
        category = relative.parts[0]
        match = FILENAME.fullmatch(path.name)
        if not match or category not in CATEGORIES:
            issues.append({"path": relative.as_posix(), "problem": "Kategorie oder Dateiname nicht erkannt"})
            continue
        video_id = match["id"]
        source = {"category": category, "path": relative.as_posix(), "playlist": playlists[category]}
        try:
            body = clean_subtitle(path.read_text(encoding="utf-8-sig"))
        except (UnicodeError, ValueError) as error:
            issues.append({"id": video_id, "path": source["path"], "problem": str(error)})
            continue
        groups.setdefault(video_id, []).append((source, match["title"], body))
    return len(files), groups, issues


def import_subtitles(root, output):
    file_count, groups, issues = scan_source(root)
    manifest_path = output / "sources.json"
    previous = read_json(manifest_path, {"videos": {}})
    videos = dict(previous["videos"])
    rejected_ids = {issue["id"] for issue in issues if "id" in issue}
    for video_id, copies in sorted(groups.items()):
        if video_id in rejected_ids:
            continue
        normalized = {" ".join(body.split()) for _, _, body in copies}
        if len(normalized) != 1:
            issues.append({
                "id": video_id,
                "paths": [source["path"] for source, _, _ in copies],
                "problem": "Abweichende Transkripte für dieselbe Video-ID",
            })
            continue
        _, title, body = copies[0]
        if existing := previous["videos"].get(video_id):
            try:
                previous_body = transcript_body(output, existing)
            except (OSError, ValueError):
                previous_body = ""
            if digest(previous_body) == existing["sha256"] and " ".join(previous_body.split()) in normalized:
                # Caption reflow alone does not invalidate a reviewed card.
                body = previous_body
        video = {
            "id": video_id,
            "title": title,
            "url": youtube(video_id),
            "transcript": f"transcripts/{video_id}.md",
            "sha256": digest(body),
            "categories": sorted({source["category"] for source, _, _ in copies}),
            "sources": [source for source, _, _ in copies],
        }
        write_text(output / video["transcript"], transcript_page(video, body))
        videos[video_id] = video

    videos = dict(sorted(videos.items()))
    missing = sorted(set(previous["videos"]) - groups.keys() - rejected_ids)
    manifest = {"schema": 1, "input_files": file_count, "videos": videos, "missing_ids": missing, "issues": issues}
    write_json(manifest_path, manifest)
    render_cards(output, videos)
    print(f"{file_count} SRT-Dateien, {len(videos)} Transkripte, {len(issues)} Konflikte oder Importfehler, {len(missing)} fehlende Bestandsvideos.")
    return bool(issues or missing)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    importer = commands.add_parser("import", help="SRT-Dateien importieren")
    importer.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    extract = commands.add_parser("extract", help="Lernkarten erstellen oder die Markdown-Ansicht aktualisieren")
    extract.add_argument("--model", default="gemma4:e4b")
    extract.add_argument("--limit", type=int)
    extract.add_argument("--render-only", action="store_true")
    extract.add_argument("--video", action="append", default=[], metavar="VIDEO_ID")
    vocabulary = commands.add_parser("export-wortschatz", help="Wortschatzdaten für die Website exportieren")
    vocabulary.add_argument("--mapping", type=Path, default=DEFAULT_MAPPING)
    vocabulary.add_argument("--destination", type=Path, default=DEFAULT_DESTINATION)
    for command in (importer, extract, vocabulary):
        command.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    if args.command == "extract" and args.limit is not None and args.limit < 1:
        parser.error("--limit muss größer als 0 sein")
    try:
        with output_lock(args.output):
            if args.command == "import":
                return int(import_subtitles(args.source, args.output))
            if args.command == "export-wortschatz":
                export_wortschatz(args.output, args.mapping, args.destination)
                return 0
            return extract_cards(args)
    except (OSError, ValueError) as error:
        print(f"Fehler: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
