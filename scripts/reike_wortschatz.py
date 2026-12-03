"""Export an editable Reike headword index as static site data."""

import json
from pathlib import Path

from reike_cards import EMPHASIS, literal_example
from reike_support import digest, read_json, transcript_body, write_json


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MAPPING = ROOT / "scripts" / "reike-headwords.json"
DEFAULT_DESTINATION = ROOT / "assets" / "data" / "reike-wortschatz.json"
KINDS = {"verb", "adjektiv", "nomen", "wortgruppe", "weitere"}


def load_cards(knowledge):
    cards = {}
    for path in sorted((knowledge / "card-data").glob("*.json")):
        for card in read_json(path, {})["cards"]:
            cards[f"{path.stem}:{card['id']}"] = card
    if not cards:
        raise ValueError(f"Keine Reike-Lernkarten gefunden: {knowledge}")
    return cards


def fingerprint(card):
    content = {key: card[key] for key in ("title", "rule", "examples", "sources")}
    return digest(json.dumps(content, ensure_ascii=False, sort_keys=True))


def normalized(text):
    return " ".join(text.lower().split())


def export_wortschatz(knowledge, mapping_path, destination):
    cards = load_cards(knowledge)
    manifest = read_json(knowledge / "sources.json", {})
    videos = manifest.get("videos", {})
    mapping = read_json(mapping_path, {})
    unmapped = sorted(ref for ref in cards if not mapping.get(ref, {}).get("entries"))
    if unmapped:
        raise ValueError(f"{len(unmapped)} Lernkarten ohne Wortschatz-Zuordnung: {', '.join(unmapped)}")

    vocabulary = {}
    sources = {}
    bodies = {}
    # Supplementary reviews add senses after the original entries, keeping existing sense URLs stable.
    for ref in sorted(cards, key=lambda ref: mapping[ref].get("supplement", False)):
        card = cards[ref]
        mapping_card = mapping[ref]
        current = fingerprint(card) == mapping_card.get("fingerprint")
        for item in mapping_card["entries"]:
            word, core, kind = (item[key] for key in ("word", "core", "kind"))
            definition = item.get("definition", card["rule"])
            if not all(isinstance(value, str) and value.strip() for value in (word, core, definition)) or kind not in KINDS:
                raise ValueError(f"{ref}: Unvollständiger oder ungültiger Wortschatzeintrag")
            definition = EMPHASIS.sub(r"\2", definition)
            source_ids = item.get("sources", list(card["sources"]))
            if not source_ids or any(source not in videos or source not in card["sources"] for source in source_ids):
                raise ValueError(f"{ref}: Ungültige Quellen für {word}")

            examples = []
            for example in item.get("examples", card["examples"]):
                source = example["video_id"]
                if source not in source_ids:
                    raise ValueError(f"{ref}: Beispiel ohne zugeordnete Quelle für {word}")
                if source not in bodies:
                    bodies[source] = transcript_body(knowledge, videos[source])
                exact = literal_example(bodies[source], example["text"])
                if not exact:
                    raise ValueError(f"{ref}: Unbelegtes Beispiel für {word} ({source})")
                examples.append({"text": exact, "source": source})
            if not examples:
                raise ValueError(f"{ref}: Kein Beispiel im Transkript für {word}")
            default_review = not {"definition", "examples", "sources"}.intersection(item)
            is_reviewed = (
                current and card["status"] == "reviewed" and item.get("reviewed", default_review)
                and all(videos[source]["sha256"] == card["sources"][source] for source in source_ids)
            )
            for source in source_ids:
                sources[source] = videos[source]["title"]

            key = (word.casefold(), kind)
            entry = vocabulary.setdefault(key, {"word": word, "core": core, "kind": kind, "senses": {}})
            if normalized(entry["core"]) != normalized(core):
                raise ValueError(f"{ref}: Unterschiedliche Sortierwörter für {word}: {entry['core']} / {core}")
            sense_key = item.get("merge", normalized(definition))
            sense = entry["senses"].setdefault(sense_key, {
                "definition": definition, "examples": [], "sources": [], "cards": [], "reviewed": True,
            })
            sense["examples"].extend(example for example in examples if example not in sense["examples"])
            sense["sources"].extend(source for source in source_ids if source not in sense["sources"])
            if ref not in sense["cards"]:
                sense["cards"].append(ref)
            sense["reviewed"] &= is_reviewed

    entries = []
    for entry in vocabulary.values():
        entry["senses"] = list(entry["senses"].values())
        entries.append(entry)
    payload = {"sources": dict(sorted(sources.items())), "entries": entries}
    payload["revision"] = digest(json.dumps(payload, ensure_ascii=False, sort_keys=True))
    write_json(destination, payload)
    print(f"{len(cards)} Lernkarten → {len(entries)} Stichwörter · {len(sources)} Videos")
