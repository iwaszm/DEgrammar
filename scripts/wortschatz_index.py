"""Build the local embedding index and the static, reviewed word relations."""

import argparse
import heapq
import json
import math
import sys
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

from reike_support import digest, read_json, write_json


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "assets/data/reike-wortschatz.json"
RELATIONS = DATA.with_name("reike-wortschatz-relations.json")
EDITORIAL = ROOT / "scripts/wortschatz-relations.json"
INDEX = ROOT / "knowledge/reike/wortschatz-index.json"
MODEL = "embeddinggemma-2:740m"
OLLAMA = "http://127.0.0.1:11434"
CANDIDATE_COUNT = 8


def word_id(entry):
    word = quote(entry["word"], safe="-_.!~*'()")
    return f"{entry['kind']}/{word}"


def sense_id(entry, sense):
    content = json.dumps([sense["definition"], sense["examples"]], ensure_ascii=False, sort_keys=True)
    return f"{word_id(entry)}:{digest(content)[:20]}"


def source_senses(data):
    return {
        sense_id(entry, sense): (entry, sense)
        for entry in data["entries"] for sense in entry["senses"]
    }


def ollama(path, data=None, timeout=30):
    body = json.dumps(data, ensure_ascii=False).encode("utf-8") if data is not None else None
    request = Request(OLLAMA + path, body, {"Content-Type": "application/json"})
    with urlopen(request, timeout=timeout) as response:
        return json.load(response)


def model_digest():
    for model in ollama("/api/tags", timeout=3)["models"]:
        if model["name"] == MODEL:
            return model["digest"]
    raise ValueError(f"Ollama-Modell fehlt: {MODEL}")


def unit_vector(vector):
    length = math.hypot(*vector)
    if not length or not math.isfinite(length):
        raise ValueError("Ungültiger Ollama-Vektor")
    return [value / length for value in vector]


def embed(inputs, timeout=150):
    vectors = ollama("/api/embed", {"model": MODEL, "input": inputs, "truncate": False}, timeout)["embeddings"]
    if len(vectors) != len(inputs) or len({len(vector) for vector in vectors}) != 1:
        raise ValueError("Ollama lieferte eine ungültige Vektormenge")
    return [unit_vector(vector) for vector in vectors]


def document_text(entry, sense):
    examples = " ".join(example["text"] for example in sense["examples"])
    return f"title: {entry['word']} | text: {sense['definition']} {examples}"


def nearest(previous, vectors, words, changed):
    result = {}
    for ref, vector in vectors.items():
        old = previous.get(ref, [])
        if ref in changed or not old or any(other not in vectors for other, _ in old):
            cached = []
            compare = vectors
        else:
            cached = [(other, score) for other, score in old if other not in changed]
            compare = changed
        ranked = cached + [
            (other, math.sumprod(vector, vectors[other]))
            for other in compare if words[other] != words[ref]
        ]
        result[ref] = heapq.nsmallest(CANDIDATE_COUNT, ranked, key=lambda match: (-match[1], match[0]))
    return result


def build_index(data, destination):
    senses = source_senses(data)
    identity = model_digest()
    existing = read_json(destination, {})
    if existing.get("model_digest") != identity or existing.get("format") != 1:
        existing = {}
    previous_vectors = existing.get("vectors", {})
    vectors = {ref: previous_vectors[ref] for ref in senses if ref in previous_vectors}
    pending = [ref for ref in senses if ref not in vectors]
    for start in range(0, len(pending), 24):
        refs = pending[start:start + 24]
        vectors.update(zip(refs, embed([document_text(*senses[ref]) for ref in refs]), strict=True))
        print(f"{len(vectors)}/{len(senses)} Vektoren", flush=True)
    if len({len(vector) for vector in vectors.values()}) != 1:
        raise ValueError("Vektoren haben unterschiedliche Dimensionen")
    if model_digest() != identity:
        raise ValueError("Das Ollama-Modell wurde während der Indexierung ausgetauscht")
    words = {ref: word_id(entry) for ref, (entry, _) in senses.items()}
    candidates = nearest(existing.get("candidates", {}), vectors, words, set(pending))
    write_json(destination, {
        "format": 1, "model": MODEL, "model_digest": identity,
        "vectors": vectors, "candidates": candidates,
    })
    print(f"{len(senses)} Bedeutungen indexiert, {len(pending)} neu berechnet")


def export_relations(data, editorial, destination):
    entries = {word_id(entry): entry for entry in data["entries"]}
    senses = source_senses(data)
    positions = {
        sense_id(entry, sense): index
        for entry in data["entries"] for index, sense in enumerate(entry["senses"])
    }
    families = {}
    for group in editorial["families"].values():
        members = [ref for ref in dict.fromkeys(group) if ref in entries]
        if len(members) > 1:
            for ref in members:
                links = families.setdefault(ref, {})
                links.update(dict.fromkeys(member for member in members if member != ref))
    synonyms = {}
    for left, right in editorial["synonyms"]:
        if left not in senses or right not in senses:
            print(f"Synonympaar erneut prüfen: {left} ↔ {right}", file=sys.stderr)
            continue
        left_word = word_id(senses[left][0])
        right_word = word_id(senses[right][0])
        if left_word != right_word:
            synonyms.setdefault(left, {})[right_word] = positions[right]
            synonyms.setdefault(right, {})[left_word] = positions[left]
    by_word = {
        ref: {
            "family": list(families.get(ref, {})),
            "synonyms": [
                [{"id": target, "sense": position} for target, position in synonyms.get(sense_id(entry, sense), {}).items()]
                for sense in entry["senses"]
            ],
        }
        for ref, entry in entries.items()
        if ref in families or any(sense_id(entry, sense) in synonyms for sense in entry["senses"])
    }
    write_json(destination, {"revision": data["revision"], "words": by_word})
    print(f"{len(families)} Wörter mit Wortfamilien · {len(synonyms)} Bedeutungen mit geprüften Synonymen")


def show_candidates(data, word):
    senses = source_senses(data)
    index = read_json(INDEX, {})
    if not index:
        raise ValueError("Den semantischen Index zuerst erstellen")
    for ref, (entry, sense) in senses.items():
        if word.casefold() != entry["word"].casefold():
            continue
        print(f"\n{entry['word']} · {sense['definition']}\n{ref}")
        for other, score in index["candidates"].get(ref, []):
            if other in senses:
                target, meaning = senses[other]
                print(f"  {score:.3f} {target['word']} · {meaning['definition']}\n        {other}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--relations-only", action="store_true")
    mode.add_argument("--candidates", metavar="STICHWORT")
    args = parser.parse_args()
    try:
        data = read_json(DATA, None)
        if args.candidates:
            show_candidates(data, args.candidates)
            return
        if not args.relations_only:
            build_index(data, INDEX)
        export_relations(data, read_json(EDITORIAL, {"families": {}, "synonyms": []}), RELATIONS)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Fehler: {error}\n")


if __name__ == "__main__":
    main()
