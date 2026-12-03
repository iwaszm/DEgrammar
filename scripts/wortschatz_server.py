"""Serve DEgrammar and hybrid Wortschatz search on loopback."""

import argparse
import json
import math
from functools import lru_cache
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

from reike_support import read_json
from wortschatz_index import DATA, INDEX, MODEL, ROOT, embed, model_digest, sense_id, word_id


ENDPOINT = "/api/wortschatz/search"
MIN_SCORE = 0.68


@lru_cache(maxsize=1)
def load_index(index_version, data_version):
    data = read_json(DATA, {})
    index = read_json(INDEX, {})
    expected = {}
    for entry in data["entries"]:
        for i, sense in enumerate(entry["senses"]):
            expected[sense_id(entry, sense)] = (word_id(entry), i)
    if index.get("format") != 1 or index.get("model") != MODEL or expected.keys() != index["vectors"].keys():
        raise ValueError("Der Wortschatzindex muss neu erstellt werden")
    return index, expected


@lru_cache(maxsize=128)
def query_vector(query, model_identity):
    return embed([f"task: search result | query: {query}"], timeout=12)[0]


def rank(query, index, entries):
    vector = query_vector(query, index["model_digest"])
    best = {}
    for ref, row in index["vectors"].items():
        if len(row) != len(vector):
            raise ValueError("Die Modelle liefern unterschiedliche Vektordimensionen")
        score = math.sumprod(vector, row)
        if score < MIN_SCORE:
            continue
        word, sense = entries[ref]
        if score > best.get(word, (0, 0))[0]:
            best[word] = (score, sense)
    ranked = sorted(best.items(), key=lambda item: (-item[1][0], item[0]))
    if not ranked:
        return []
    cutoff = max(MIN_SCORE, ranked[0][1][0] - 0.07)
    return [{"id": word, "sense": sense} for word, (score, sense) in ranked[:24] if score >= cutoff]


class WortschatzHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        if self.command in ("GET", "HEAD"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        target = (ROOT / path.lstrip("/")).resolve()
        if target == ROOT:
            self.path = "/index.html"
        elif target != ROOT / "index.html" and (
            ROOT / "assets" not in target.parents or not target.is_file()
        ):
            self.send_error(404)
            return None
        else:
            self.path = "/" + target.relative_to(ROOT).as_posix()
        return super().send_head()

    def reply(self, status, value):
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def do_POST(self):
        if self.path != ENDPOINT:
            self.send_error(404)
            return
        if self.headers.get_content_type() != "application/json":
            self.reply(415, {"error": "application/json erforderlich"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4096:
                raise ValueError
            query = json.loads(self.rfile.read(length))["query"].strip()
            if not 0 < len(query) <= 250:
                raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            self.reply(400, {"error": "Ungültige Suchanfrage"})
            return
        try:
            index, entries = load_index(INDEX.stat().st_mtime_ns, DATA.stat().st_mtime_ns)
            if model_digest() != index["model_digest"]:
                raise ValueError("Ollama-Modell stimmt nicht mit dem Index überein")
            hits = rank(query, index, entries)
        except (OSError, ValueError, KeyError):
            self.reply(503, {"error": "Semantische Suche nicht verfügbar"})
            return
        self.reply(200, {"hits": hits})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), WortschatzHandler) as server:
        print(f"Wortschatz lokal auf Port {server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
