"""The name finder of the knowledge sources (ADR 0470): finds the names of people in text, locally.

The API posts passages of a document it removes people from (ADR 0466) and gets the names back;
nothing is stored and nothing leaves the server. Presidio (MIT) reads the text with spaCy's
pipelines (MIT): English and German with their own, every other language with the multilingual one.

It listens on the loopback only, answers only with the key in /etc/academy-names.env, and runs in a
systemd sandbox without network (deploy/names-sandbox.conf). Only the standard library serves HTTP.
"""

import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

# What one request may carry: a few batches of passages, never a whole huge document.
MAX_BODY = 4 * 1024 * 1024
MAX_TEXTS = 1000
# A name is at most this long; longer "names" are the model running over a list.
MAX_NAME = 120
# Below this score spaCy's guess is too likely a word (Presidio gives its NER hits 0.85).
MIN_SCORE = 0.5
PIPELINES = {"en": "en_core_web_md", "de": "de_core_news_md", "xx": "xx_ent_wiki_sm"}
# Labels spaCy gives that aren't people: kept out so Presidio doesn't warn about each.
NOT_PEOPLE = ["ORG", "LOC", "GPE", "MISC", "NORP", "FAC", "PRODUCT", "EVENT", "WORK_OF_ART", "LAW", "LANGUAGE"]
NOT_PEOPLE += ["DATE", "TIME", "PERCENT", "MONEY", "QUANTITY", "ORDINAL", "CARDINAL"]


def pipeline_for(language):
    """The pipeline for a language code as the analysis gives it ("de", "de-AT", "German" is xx)."""
    code = (language or "").strip().lower()[:2]
    return code if code in PIPELINES and code != "xx" else "xx"


def build_analyzer():
    from presidio_analyzer import AnalyzerEngine, RecognizerRegistry
    from presidio_analyzer.nlp_engine import NlpEngineProvider
    from presidio_analyzer.predefined_recognizers import SpacyRecognizer

    languages = list(PIPELINES)
    nlp = NlpEngineProvider(
        nlp_configuration={
            "nlp_engine_name": "spacy",
            "models": [{"lang_code": lang, "model_name": model} for lang, model in PIPELINES.items()],
            "ner_model_configuration": {
                "model_to_presidio_entity_mapping": {"PER": "PERSON", "PERSON": "PERSON"},
                "labels_to_ignore": NOT_PEOPLE,
                "low_score_entity_names": [],
            },
        }
    ).create_engine()
    # Only people: e-mail, phone, IBAN and log-ins the API replaces by its own patterns.
    registry = RecognizerRegistry(supported_languages=languages)
    for lang in languages:
        registry.add_recognizer(SpacyRecognizer(supported_language=lang, supported_entities=["PERSON"]))
    return AnalyzerEngine(nlp_engine=nlp, registry=registry, supported_languages=languages)


def clean_name(raw):
    name = " ".join(raw.split()).strip(" .,;:()[]{}\"'")
    if len(name) < 3 or len(name) > MAX_NAME or not any(c.isalpha() for c in name):
        return None
    # Placeholders the API wrote, and markup that isn't a name.
    if name.startswith("[") or "|" in name or "@" in name:
        return None
    return name


def find_names(analyzer, language, texts):
    lang = pipeline_for(language)
    out = []
    for text in texts:
        seen = []
        for hit in analyzer.analyze(text=text, language=lang, entities=["PERSON"], score_threshold=MIN_SCORE):
            name = clean_name(text[hit.start : hit.end])
            if name and name not in seen:
                seen.append(name)
        out.append(seen)
    return out


class Handler(BaseHTTPRequestHandler):
    analyzer = None
    key = ""

    def log_message(self, fmt, *args):  # The text is never logged; the journal gets errors only.
        pass

    def answer(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            return self.answer(200, {"status": "ok"})
        self.answer(404, {"error": "not_found"})

    def do_POST(self):
        if self.path != "/v1/names":
            return self.answer(404, {"error": "not_found"})
        if not self.key or not hmac.compare_digest(self.headers.get("x-api-key", ""), self.key):
            return self.answer(401, {"error": "unauthorized"})
        length = int(self.headers.get("content-length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self.answer(413, {"error": "too_large"})
        try:
            body = json.loads(self.rfile.read(length))
            texts = body["texts"]
            if not isinstance(texts, list) or len(texts) > MAX_TEXTS or not all(isinstance(t, str) for t in texts):
                raise ValueError("texts")
            language = body.get("language") or ""
            if not isinstance(language, str):
                raise ValueError("language")
        except (ValueError, KeyError, TypeError):
            return self.answer(400, {"error": "bad_request"})
        try:
            names = find_names(self.analyzer, language, texts)
        except Exception as err:  # noqa: BLE001 -- one bad text must not stop the service
            print(f"names: reading failed: {type(err).__name__}", file=sys.stderr)
            return self.answer(500, {"error": "failed"})
        self.answer(200, {"names": names})


def main():
    Handler.key = os.environ.get("NAMES_API_KEY", "")
    if not Handler.key:
        sys.exit("NAMES_API_KEY is not set")
    Handler.analyzer = build_analyzer()
    port = int(os.environ.get("NAMES_PORT", "5002"))
    # One request at a time: the pipelines are CPU-bound and the API sends its batches in turn.
    HTTPServer(("127.0.0.1", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
