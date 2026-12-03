import contextlib
from io import StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from reike import clean_subtitle, import_subtitles
from reike_cards import draft_cards, extract_cards, render_cards
from reike_support import read_json, transcript_body, write_json
from reike_wortschatz import export_wortschatz, fingerprint


FIRST = "AAAAAAA1111"
SECOND = "BBBBBBB2222"
BODY = "Heute kommt der Bus zu spät."


class ReikeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "subtitles"
        self.output = Path(self.tmp.name) / "knowledge"

    def subtitle(self, category, video_id, body):
        folder = self.root / category
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"001 - Ein Video [{video_id}].de-DE.srt"
        path.write_text(f"1\n00:00:00,280 --> 00:00:06,200\n{body}\n", encoding="utf-8-sig")
        return path

    def run_import(self):
        with contextlib.redirect_stdout(StringIO()):
            return import_subtitles(self.root, self.output)

    def manifest(self):
        return read_json(self.output / "sources.json", None)

    def snapshot(self):
        return {
            path.relative_to(self.output): (path.stat().st_mtime_ns, path.read_bytes())
            for path in self.output.rglob("*") if path.is_file()
        }

    def test_wortschatz_reuses_mapping_and_preserves_last_export(self):
        examples = {FIRST: "Ich freue mich auf deinen Besuch.", SECOND: "Wir freuen uns auf den Urlaub."}
        self.subtitle("Grammatik", FIRST, examples[FIRST])
        self.subtitle("Verben", SECOND, examples[SECOND])
        self.assertFalse(self.run_import())
        videos = self.manifest()["videos"]
        mapping_path = self.output / "headwords.json"
        destination = self.output / "site.json"
        mapping = {}
        for source, example in examples.items():
            card = {
                "id": "k1", "status": "reviewed", "title": "freuen",
                "rule": "Freude über etwas Zukünftiges empfinden.",
                "examples": [{"video_id": source, "text": example}],
                "sources": {source: videos[source]["sha256"]},
            }
            write_json(self.output / "card-data" / f"{source}.json", {"cards": [card]})
            mapping[f"{source}:k1"] = {
                "fingerprint": fingerprint(card),
                "entries": [{"word": "sich auf etwas freuen", "core": "freuen", "kind": "verb", "merge": "Vorfreude"}],
            }

        write_json(mapping_path, mapping)
        with contextlib.redirect_stdout(StringIO()):
            export_wortschatz(self.output, mapping_path, destination)
        entry, = read_json(destination, {})["entries"]
        self.assertEqual(entry["core"], "freuen")
        sense, = entry["senses"]
        self.assertTrue(sense["reviewed"])
        self.assertEqual(set(sense["sources"]), set(examples))
        self.assertEqual({example["source"] for example in sense["examples"]}, set(examples))

        card["rule"] = "Sich auf etwas Kommendes freuen."
        write_json(self.output / "card-data" / f"{SECOND}.json", {"cards": [card]})
        with contextlib.redirect_stdout(StringIO()):
            export_wortschatz(self.output, mapping_path, destination)
        entry, = read_json(destination, {})["entries"]
        self.assertFalse(entry["senses"][0]["reviewed"])
        self.assertEqual(read_json(mapping_path, {}), mapping)

        previous = destination.read_bytes()
        write_json(self.output / "card-data" / f"{SECOND}.json", {"cards": [card, dict(card, id="k2")]})
        with self.assertRaisesRegex(ValueError, f"{SECOND}:k2"):
            export_wortschatz(self.output, mapping_path, destination)
        self.assertEqual(destination.read_bytes(), previous)

    def test_srt_keeps_text_after_blank_lines(self):
        subtitle = (
            "1\n00:00:00,280 --> 00:00:06,200\n\n"
            "Sie freut sich auf\\h\n den Urlaub.\n\nWer kommt mit?\n\n"
            "2\n00:00:06,200 --> 00:00:09,440\n24 Personen.\n"
        )
        self.assertEqual(
            clean_subtitle(subtitle),
            "Sie freut sich auf den Urlaub.\n\nWer kommt mit? 24 Personen.",
        )

    def test_incremental_import_review_and_conflict(self):
        original = self.subtitle("Grammatik", FIRST, BODY)
        (original.parent / "download-command.txt").write_text(
            "https://www.youtube.com/playlist?list=PLabc123", encoding="utf-8"
        )
        self.assertFalse(self.run_import())
        before = self.snapshot()
        self.assertFalse(self.run_import())
        self.assertEqual(before, self.snapshot())
        initial = self.manifest()["videos"][FIRST]
        self.assertEqual(initial["sources"][0]["playlist"], "https://www.youtube.com/playlist?list=PLabc123")

        card = {
            "id": "k1", "status": "reviewed", "title": "zu spät", "rule": "Eine Zeitangabe.",
            "keywords": ["Zeit"], "examples": [{"video_id": FIRST, "text": BODY}],
            "sources": {FIRST: initial["sha256"]},
        }
        batch = self.output / "card-data" / f"{FIRST}.json"
        write_json(batch, {"cards": [card]})
        render_cards(self.output, self.manifest()["videos"])

        self.subtitle("Verben", SECOND, "Der Zug fährt zu spät ab.")
        self.assertFalse(self.run_import())
        self.assertEqual(before[Path(initial["transcript"])], self.snapshot()[Path(initial["transcript"])])
        self.assertEqual(set(self.manifest()["videos"]), {FIRST, SECOND})

        copy = self.subtitle("Wortschatz", FIRST, "Heute kommt der Bus\n\nzu spät.")
        self.assertFalse(self.run_import())
        updated = self.manifest()["videos"][FIRST]
        self.assertEqual(updated["categories"], ["Grammatik", "Wortschatz"])
        self.assertEqual(updated["sha256"], initial["sha256"])
        self.assertEqual(read_json(batch, None)["cards"][0]["status"], "reviewed")

        second = self.manifest()["videos"][SECOND]
        card["sources"][SECOND] = second["sha256"]
        card["examples"].append({"video_id": SECOND, "text": "Der Zug fährt zu spät ab."})
        write_json(batch, {"cards": [card]})
        render_cards(self.output, self.manifest()["videos"])
        rendered = (self.output / "cards" / f"{FIRST}.md").read_text(encoding="utf-8")
        for source in (updated, second):
            self.assertIn(f"../{source['transcript']}", rendered)
            self.assertIn(source["url"], rendered)
        self.assertIn(
            f"../cards/{FIRST}.md#k1",
            (self.output / "categories" / "Verben.md").read_text(encoding="utf-8"),
        )

        self.subtitle("Wortschatz", FIRST, "Der Bus fährt früher.")
        self.assertTrue(self.run_import())
        self.assertEqual(self.manifest()["issues"][0]["id"], FIRST)
        self.assertEqual(self.manifest()["videos"][FIRST], updated)
        self.assertEqual(transcript_body(self.output, updated), BODY)

        copy.unlink()
        revised = "Der Bus kommt heute später an."
        self.subtitle("Grammatik", FIRST, revised)
        self.assertFalse(self.run_import())
        changed = self.manifest()["videos"][FIRST]
        self.assertNotEqual(changed["sha256"], updated["sha256"])
        self.assertEqual(transcript_body(self.output, changed), revised)
        saved = read_json(batch, None)["cards"][0]
        self.assertEqual(saved, dict(card, status="needs_review"))
        self.assertIn("Quelle geändert", (self.output / "cards" / f"{FIRST}.md").read_text(encoding="utf-8"))

    @patch("reike_cards.request_json")
    def test_model_examples_must_appear_in_transcript(self, request):
        request.return_value = {"choices": [{"message": {"content": """{"cards":[
            {"title":"Heute","rule":"Zeitangabe","keywords":["Zeit"],"example":"Heute kommt der Bus zu spät"},
            {"title":"Morgen","rule":"Zeitangabe","keywords":["Zeit"],"example":"Morgen kommt der Zug früh."}
        ]}"""}}]}
        cards = draft_cards(
            "Heute kommt der Bus **zu spät**.",
            {"title": "Der Bus", "id": FIRST, "sha256": "hash"},
            "test",
        )
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["examples"], [{"video_id": FIRST, "text": BODY}])
        self.assertEqual(cards[0]["sources"], {FIRST: "hash"})
        self.assertEqual(cards[0]["status"], "needs_review")

    @patch("reike_cards.request_json")
    def test_regular_lesson_can_keep_more_than_three_senses(self, request):
        examples = ["Das ist der erste Satz.", "Das ist der zweite Satz.",
                    "Das ist der dritte Satz.", "Das ist der vierte Satz."]
        drafts = [{"title": "Ein Stichwort", "rule": f"Bedeutung {number}",
                   "keywords": ["Deutsch", "Grammatik"], "example": example}
                  for number, example in enumerate(examples, 1)]
        request.return_value = {"choices": [{"message": {"content": json.dumps({"cards": drafts})}}]}
        video = {"title": "Ausdrücke für den Alltag", "id": FIRST, "sha256": "hash"}
        self.assertEqual(len(draft_cards(" ".join(examples), video, "test")), 4)
        schema = request.call_args.args[1]["response_format"]["json_schema"]["schema"]
        self.assertNotIn("maxItems", schema["properties"]["cards"])

    @patch("reike_cards.request_json")
    def test_announced_sense_count_overrides_summary_limit(self, request):
        examples = ["Das ist der erste Satz.", "Das ist der zweite Satz.",
                    "Das ist der dritte Satz.", "Das ist der vierte Satz."]
        drafts = [{"title": f"Bedeutung {i}", "rule": "Eine Bedeutung.",
                   "keywords": ["Deutsch", "Grammatik"], "example": example}
                  for i, example in enumerate(examples, 1)]
        reply = {"message": {"content": json.dumps({"cards": drafts})}}
        request.return_value = {"choices": [reply]}
        video = {"title": "Kennst du diese 4 Bedeutungen?", "id": FIRST, "sha256": "hash"}
        self.assertEqual(len(draft_cards(" ".join(examples), video, "test")), 4)
        schema = request.call_args.args[1]["response_format"]["json_schema"]["schema"]
        self.assertEqual(schema["properties"]["cards"]["minItems"], 4)
        self.assertEqual(schema["properties"]["cards"]["maxItems"], 4)
        reply["message"]["content"] = json.dumps({"cards": drafts[:2]})
        with self.assertRaisesRegex(ValueError, "4 angekündigte Bedeutungen, aber 2"):
            draft_cards(" ".join(examples), video, "test")

    @patch("reike_cards.request_json")
    def test_existing_card_batch_is_preserved(self, request):
        self.subtitle("Grammatik", FIRST, BODY)
        self.assertFalse(self.run_import())
        batch = self.output / "card-data" / f"{FIRST}.json"
        # An empty batch can be intentional after moving the cards to a merged source.
        write_json(batch, {"cards": []})
        args = SimpleNamespace(
            output=self.output, render_only=False, model="test", limit=None, video=[FIRST],
        )
        with contextlib.redirect_stdout(StringIO()):
            self.assertEqual(extract_cards(args), 0)
        request.assert_not_called()
        self.assertEqual(read_json(batch, None), {"cards": []})
