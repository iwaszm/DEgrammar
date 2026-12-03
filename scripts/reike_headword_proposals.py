"""Suggest headword annotations through local Ollama without replacing the mapping."""

import argparse
import json
from pathlib import Path

from reike_cards import request_json
from reike_support import read_json, write_json
from reike_wortschatz import DEFAULT_MAPPING, fingerprint, load_cards


KINDS = {"V": "verb", "A": "adjektiv", "N": "nomen", "W": "wortgruppe", "P": "weitere"}
PROMPT = """Erstelle das alphabetische Stichwortregister eines DEUTSCHEN Wörterbuchs.
Pro Eingabenummer gib genau einen Datensatz mit Nummer, Stichwort, Kernwort und Typ aus.
Typ: V Verb inklusive Valenz, A Adjektiv, N Nomen, W Wortgruppe/Idiom, P sonstiges Wort.
Kernwort ist genau EIN Wort und allein für die Sortierung. Nomen groß, Verben im Infinitiv.
Bei Themen-Titeln wähle den tatsächlich erklärten Begriff. Bei mehreren Lexemen wähle das erste.
Beispiele als JSON: {"rows":[{"n":1,"w":"sich auf etwas freuen","k":"freuen","t":"V"},
{"n":2,"w":"an den Haaren herbeiziehen","k":"Haar","t":"W"},
{"n":3,"w":"zuliebe","k":"zuliebe","t":"P"}]}."""
SCHEMA = {
    "type": "object", "required": ["rows"], "additionalProperties": False,
    "properties": {"rows": {"type": "array", "items": {
        "type": "object", "required": ["n", "w", "k", "t"], "additionalProperties": False,
        "properties": {"n": {"type": "integer"}, "w": {"type": "string"}, "k": {"type": "string"},
                       "t": {"type": "string", "enum": list(KINDS)}},
    }}},
}


def propose(knowledge, mapping_path, model):
    cards = load_cards(knowledge)
    mapping = read_json(mapping_path, {})
    destination = knowledge / "wortschatz-proposals.json"
    saved = read_json(destination, {})
    def still_needed(ref, card):
        return all(fingerprint(card) != data.get(ref, {}).get("fingerprint") for data in (mapping, saved))

    if not any(still_needed(ref, card) for ref, card in cards.items()):
        print("Keine weiteren Stichwortvorschläge erforderlich.")
        return 0
    if model not in {item["id"] for item in request_json("/models")["data"]}:
        raise ValueError(f"Ollama-Modell ist nicht verfügbar: {model}")

    for size in (24, 8, 3):
        remaining = [(ref, card) for ref, card in cards.items() if still_needed(ref, card)]
        for start in range(0, len(remaining), size):
            batch = remaining[start:start + size]
            numbered = "\n".join(f"{n}. {card['title']} — {card['rule'][:165]}" for n, (_, card) in enumerate(batch, 1))
            try:
                reply = request_json("/chat/completions", {
                    "model": model, "temperature": 0, "reasoning_effort": "none",
                    "max_tokens": 400 + size * 42,
                    "response_format": {"type": "json_schema", "json_schema": {"name": "register", "strict": True, "schema": SCHEMA}},
                    "messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": numbered}],
                })
                rows = json.loads(reply["choices"][0]["message"]["content"])["rows"]
                for row in rows:
                    position = row["n"]
                    if 1 <= position <= len(batch) and row["k"].strip() and row["w"].strip() and row["t"] in KINDS:
                        ref, card = batch[position - 1]
                        saved[ref] = {
                            "fingerprint": fingerprint(card),
                            "entries": [{"word": row["w"].strip(), "core": row["k"].strip(), "kind": KINDS[row["t"]]}],
                        }
                write_json(destination, saved)
            except (ValueError, KeyError) as error:
                print(error, flush=True)
            print(f"{len(saved)} Vorschläge · {destination.name}", flush=True)

    remaining = [ref for ref, card in cards.items() if still_needed(ref, card)]
    if remaining:
        print(f"Ohne Vorschlag: {', '.join(remaining)}")
    return int(bool(remaining))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_MAPPING.parents[1] / "knowledge" / "reike")
    parser.add_argument("--mapping", type=Path, default=DEFAULT_MAPPING)
    parser.add_argument("--model", default="gemma4:e4b")
    args = parser.parse_args()
    try:
        return propose(args.output, args.mapping, args.model)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Fehler: {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
