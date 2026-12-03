from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from reike_support import read_json
from wortschatz_index import build_index, export_relations, sense_id, word_id
from wortschatz_server import rank


def entry(word, *definitions):
    return {
        "kind": "verb", "word": word, "core": word,
        "senses": [{"definition": definition, "examples": [{"text": definition, "source": "fixture"}]}
                   for definition in definitions],
    }


class WortschatzTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.output = Path(tmp.name) / "data.json"

    @patch("wortschatz_index.model_digest", return_value="model-a")
    @patch("wortschatz_index.embed")
    def test_index_reuses_unchanged_vectors_and_recomputes_modified_senses(self, embed, model):
        a = entry("eins", "eins")
        b = entry("zwei", "zwei")
        embed.return_value = [[1, 0], [1, 0]]
        build_index({"entries": [a, b]}, self.output)
        embed.assert_called_once()
        embed.reset_mock()
        build_index({"entries": [a, b]}, self.output)
        embed.assert_not_called()
        embed.return_value = [[0, 1]]
        updated = entry("zwei", "zwei geändert")
        build_index({"entries": [a, updated]}, self.output)
        self.assertIn("geändert", embed.call_args.args[0][0])
        a_ref = sense_id(a, a["senses"][0])
        new_ref = sense_id(updated, updated["senses"][0])
        self.assertEqual(read_json(self.output, {})["candidates"][a_ref], [[new_ref, 0]])
        self.assertGreater(model.call_count, 1)

    def test_only_approved_current_meanings_have_synonym_links(self):
        a = entry("abarbeiten", "Schritt für Schritt erledigen.")
        b = entry("ausarbeiten", "Im Detail entwickeln.", "Etwas konkret ausformulieren.")
        data = {"entries": [a, b], "revision": "v1"}
        editorial = {
            "families": {"Arbeit": [word_id(a), word_id(b), "verb/anarbeiten"]},
            "synonyms": [[sense_id(a, a["senses"][0]), sense_id(b, b["senses"][1])]],
        }
        export_relations(data, editorial, self.output)
        words = read_json(self.output, {})["words"]
        self.assertEqual(words[word_id(a)]["family"], [word_id(b)])
        self.assertEqual(words[word_id(a)]["synonyms"], [[{"id": word_id(b), "sense": 1}]])
        self.assertEqual(words[word_id(b)]["synonyms"], [[], [{"id": word_id(a), "sense": 0}]])
        b["senses"][1]["definition"] = "Die Erklärung wurde korrigiert."
        export_relations(data, editorial, self.output)
        self.assertEqual(read_json(self.output, {})["words"][word_id(a)]["synonyms"], [[]])

    @patch("wortschatz_server.query_vector", return_value=[1, 0])
    def test_semantic_results_keep_strongest_sense_and_reject_unrelated_words(self, embed):
        vectors = {"a0": [.69, .72], "a1": [.9, .43], "b": [.88, .47], "c": [.50, .86], "d": [.73, .68]}
        index = {"model_digest": "test", "vectors": vectors}
        entries = {"a0": ("a", 0), "a1": ("a", 1), "b": ("b", 0), "c": ("c", 0), "d": ("d", 0)}
        self.assertEqual(rank("Umschreibung", index, entries), [{"id": "a", "sense": 1}, {"id": "b", "sense": 0}])
        embed.assert_called_once_with("Umschreibung", "test")
