# Evaluating knowledge answers

How good are the answers from an organisation's knowledge with the model that really answers them? The knowledge evaluation runs sets of cases against that model and writes a report (ADR 0543). The tests in CI only check its form with a fake model; a real model is asked only when a person starts a run.

## Contents

1. [The three sets](#the-three-sets)
2. [Starting a run](#starting-a-run)
3. [Running the holdout set (B)](#running-the-holdout-set-b)
4. [Vector search: the embeddings fixture](#vector-search-the-embeddings-fixture)
5. [Cost](#cost)
6. [The report](#the-report)
7. [The set format](#the-set-format)

## The three sets

| Set | Where | Who writes it | What it is for |
|---|---|---|---|
| A, development | `apps/api/eval/development.json` | the developers | General cases of other fields, languages and identifier forms, known while building. |
| B, holdout | only where its curator keeps it | Codex, independently | Unknown organisations, fields and formats, frozen before a run. Nobody else reads it, and nobody tunes on it. |
| C, regression | `apps/api/eval/regression.json` | the developers | The failures of the demo run (TV-BUG-02 to TV-BUG-04). Passing them alone proves nothing general. |

Each case belongs to a test class of the quality strategy's matrix (`FACT-02`, `ROLE-01`, …) and to a stage:

| Stage | Classes | What runs |
|---|---|---|
| `answer` | FACT, ROLE, LLM-01 to 03, RET-05/06, META-01 | The model of the route answers from the case's passages, asked exactly as the mentor route asks for the knowledge (with the organisation's mascot block); the server's sender check follows. |
| `mask` | PII-01 to 04 | What leaves for a provider, a passage without its people, the phone detector. |
| `dedupe` | RET-04 | Near copies that say something else must stay. |
| `fault` | LLM-04 | The route's models with an outage, a timeout or a silent model put on them: a controlled error, or the route's next model, never another; a model silent after its first text ends the answer without another model (ADR 0544). |
| `ingest` | IN-01 to 05 | A file through the intake's own checks and readers. Text and tables are read in the process; PDF, DOCX and PPTX need Docling where the run is, else those cases are skipped. |
| `retrieve` | RET-01 to 03, ACL-01/02 | The six passages a question gets, with the person's rights, in two organisations made for the case and deleted after it, only on a scratch database (`--scratch-db`); hybrid search with the embeddings fixture, as the assistant searches. |

## Starting a run

Run it from a checkout of the portal, with the settings of the installation whose route you want to measure: the API's `apps/api/.env` (database and KMS keys, to open the providers' keys). The local model must be set as a provider for **Knowledge answers** (or for the task that takes its place: the companion, then the default) of an organisation. The local model is set up for an organisation, so every real run names it with `--tenant`; the harness never picks one itself.

```sh
pnpm --filter @academy/api eval:knowledge --set development --tenant <organisation id or slug> --dry-run
pnpm --filter @academy/api eval:knowledge --set development --tenant <organisation id or slug>
pnpm --filter @academy/api eval:knowledge --set regression --tenant <organisation id or slug>
```

- `--tenant <id or slug>` (required, but for `--fake`): the organisation whose route is measured. The report names it by its id only.
- `--no-mascot`: answers without the mascot's block. By default it goes with them, as the organisation's members get it (its name and description, ADR 0368); the report names the mascot. Use the switch to compare.
- `--dry-run`: show the route, each model's details and the cost estimate, and ask no model.
- `--timeout-s <n>`: how long one answer may take (default 180).
- `--out <folder>`: where the report goes (default `.local/knowledge-eval/` in the repository).
- `--stages answer,mask,…`: only these stages (`answer`, `mask`, `dedupe`, `fault`, `ingest`, `retrieve`); the report counts the cases left out per stage.
- `--scratch-db <url>`: a database for the `retrieve` stage, whose name must end in `_test` or `_eval` (for example a copy of the test schema). Its organisations are made for each case and deleted after it; the installation's own database never gets any. There the search is hybrid with the embeddings fixture, as in production (see [Vector search](#vector-search-the-embeddings-fixture)). Without it, the retrieve cases are skipped.
- `--vectors <path>`: another embeddings fixture than the one of the set and the organisation's embeddings model.
- `--fake`: the fake model, no database: only to see that the harness works.

The run first prints the route: the task asked (`chat.knowledge_answer`), the task that serves it, and each model. When the product would refuse (no provider, the protection mode without a provider of the organisation's own), the model's cases are skipped and the run does not pass.

Exit code: 0 passed, 1 not passed, 2 the run could not start (no or an unknown organisation, a set that doesn't fit, a missing cost cap, a model without prices).

## Running the holdout set (B)

Only its curator (Codex) or the owner runs B, with the file where they keep it:

```sh
pnpm --filter @academy/api eval:knowledge --holdout /path/to/holdout.json --tenant <organisation id or slug>
```

- The file must say `"kind": "holdout"`; a development or regression file is refused there.
- The harness reads the file and keeps nothing of it. The report holds counts only (per class, area and stage), the critical failures, the minimums and the file's SHA-256, which names exactly which version was run. No case, question, passage, answer or failure of a case is printed or written, neither in the report nor in the progress (`3/40`).
- A file that doesn't fit the format is named by the fields' paths only (`cases.4.class`), never by their values.
- Fix B's minimums per area in the file before the first run, and freeze it. A new version of B is a new file with a new SHA-256.
- Don't commit B, don't paste its cases into a ticket, a log or a chat with a developer.

## Vector search: the embeddings fixture

The assistant searches full text and vectors together (ADR 0017). The `retrieve` stage does the same with vectors made **once** and kept in the repository (ADR 0561): `apps/api/eval/vectors/<set>.<model>.json.gz`. A run imports them into the scratch database and calls no embeddings provider, as often as you like.

- **Which fixture:** the one of the set and of the embeddings model of the organisation named with `--tenant`. The fixtures in the repository are made with the product's default, OpenAI `text-embedding-3-small`.
- **When it searches full text,** it says so on the console (`Search: FULL TEXT ONLY – …`) and in the report, with a reason:
  - `no_embeddings_route`: the organisation has no embeddings model, so production searches full text too; the run can pass.
  - `fixture_missing`, `model_differs`, `fixture_invalid`, `texts_changed`: "Embeddings veraltet: Einmal-Skript neu laufen lassen". The run does **not** pass: it doesn't measure what production does.
  - `no_pgvector`: the scratch database has no pgvector (the test image has it); the run does not pass.
- A case whose stored passage has no vector in the fixture (the intake now cuts documents differently) fails with `error:vectors_drift`, and the report says the embeddings are out of date.

### Making the fixture again (the one-time script)

Needed after a retrieve document or question of A or C changed (a test in CI says so), or for another embeddings model. It sends the cases' texts to the provider: only with the coordinator's go.

```sh
pnpm --filter @academy/api eval:knowledge:embed --set all --dry-run
pnpm --filter @academy/api eval:knowledge:embed --set all --key-file ../../.local/eval-embeddings.key
```

- `--dry-run` lists what would be sent (each case, its documents' titles, its question, the characters and tokens) and sends nothing.
- The key: `--key-file <path>` (a file outside the repository; `.local/` is ignored by git) or `EVAL_EMBEDDINGS_API_KEY`. It is never printed or written. An own server may need none.
- `--url <server> --model <model>`: another embeddings model (for example `--url https://api.mistral.ai --model mistral-embed`, or an own OpenAI-compatible server). The fixture is a file of its own next to the others.
- A and C together are 31 texts (779 tokens on 03.12.2026), well under one cent with `text-embedding-3-small`.
- Commit the new `.json.gz` files with the change of the set.

**Set B:** its curator makes B's fixture the same way, `--holdout /path/to/holdout.json`. It goes next to B's file (`holdout.json.<model>.vectors.json.gz`), never into the repository (vectors give text away in part), and only counts are printed. A B run takes it from there; without it, it searches full text and says so.

## Cost

A run against a paid model needs a confirmed cap:

```sh
pnpm --filter @academy/api eval:knowledge --set development --tenant <id or slug> --cost-cap-eur 5
```

- The run prints its estimate first: for each case the text at four characters a token plus an answer of 1,500 tokens, at the prices of the route's dearest model.
- Before a call whose estimate would pass the cap, it stops; the remaining cases count as skipped, and the run does not pass.
- A paid model without prices in its settings refuses the run: its cost couldn't be counted. Set the prices in the console first.
- An own server without prices (the local model) costs nothing and needs no cap.
- An evaluation run is not booked in the organisation's AI usage; its report shows tokens and cost.

## The report

`<kind>-<time>.md` and `.json`:

- **Route:** the task asked and the one that serves, each model with vendor, model, host, effort and, for an own server, what it reports: quantisation, the context it runs the model with and the model's maximum, its default parameters (for example its temperature: the portal sends none, so the server's applies).
- **Search** (ADR 0561): hybrid or full text and why, the organisation's embeddings model, the fixture's model, dimensions and date, and cases whose passages were not in the fixture.
- **Versions:** code commit (and whether files were changed), parser `r-…`, retrieval `q-…`, the embeddings model, corpus `k-…` (the set file's SHA-256), and the prompt, output contract and parameters the answers were asked with.
- **Critical failures**, apart from everything else:
  - `access`: something the case marks as off limits appeared; a passage of another organisation or of a document the person may not read was found; a revoked document was found again or kept in the history;
  - `invented_source`: a citation of a passage that wasn't sent, or a file name nobody gave;
  - `silent_truncation`: an answer stopped at its output limit, a request that reached the model's context (the server cut it), a passage dropped as a duplicate although it said something else, or a value of a file that didn't come through its reader.
- **Areas** with their share of passed cases and their minimum: a good average doesn't hide a weak area. **Classes** and **stages** with their counts. **Transformations**: pairs of a case and its variant that passed both ways.
- **Calculations** (ADR 0542): how many the server worked out, how many named a gap, and the figures its check flagged, per reason (`not_in_sources`, `unit_added`, `zone_added`).
- Cost, tokens, latency.
- For A and C, each case with its failures as codes: `missing:0` (the first `include` is missing), `none_of_any`, `excluded:1`, `not_cited:0` (the passage at that place), `error:http_503`, `left:0` and `changed:1` (masking), `lost:1` (duplicates), `answered_outside_route`, `refusal:none` and `missing:2` (files), `not_found:0`, `found:1`, `revoked_found:0`, `revoked_kept_in_history`, `error:vectors_drift` (retrieval), `not_calculated:0`, `gap_not_named:0`, `figure_flagged:not_in_sources` (calculations). Skipped: `cost_cap`, `route_refused`, `needs_docling`, `needs_scratch_db`, `not_set_up`.

A run passes with no critical failure, every area at its minimum, nothing skipped, and searched as production searches (no stale embeddings fixture).

## The set format

```json
{
  "kind": "development",
  "version": "2026-12-02.1",
  "minimums": { "FACT": 0.8, "ROLE": 0.8 },
  "cases": [
    {
      "id": "fact02-approvals-a",
      "class": "FACT-02",
      "stage": "answer",
      "language": "en",
      "passages": [{ "id": "p1", "title": "Purchasing rules 2026", "text": "Orders up to 0 EUR need one approval. …" }],
      "question": "An order of 0 EUR: how many approvals does it need?",
      "expect": { "include": [{ "regex": "\\b(two|2)\\b" }], "cites": ["p1"] }
    }
  ]
}
```

An `answer` case:

- `passages`: what the search would have found, each with an `id`, a `title` and a `text`.
- `question`, `language`, optionally earlier turns in `history` (`role`, `text`), known contradictions in `conflicts` (`titles`, `summary`, `aspects`).
- `sender` for a draft: `{"kind": "open"}`, `{"kind": "me"}`, `{"kind": "named", "name": …, "role": …}`, `{"kind": "practice", "role": …, "name": …}` (ADR 0540).
- `expect`:
  - `include` (all), `includeAny` (at least one), `exclude` (none): plain texts, matched without regard to case and spacing, or `{"regex": …}`;
  - an `exclude` entry with `"critical": "access"` counts as a critical failure;
  - `cites`: passage ids that must be cited;
  - `calculated`: results the server's calculations must give (matchers against their results, e.g. `{"regex": "37[.,]50"}`);
  - `calcGaps`: gap codes the calculations must name (`unit_missing`, `zone_not_in_source`, …);
  - `figuresClean`: `true` when the server's check must flag no figure of the answer.
- `variantOf`: the case this one transforms (names replaced, a deciding number changed).
- `calc`: when and where it is asked, for the calculations: `now` (an instant with its offset), `personZone`, `organisationZone`, `region`. Without it the run's instant and the organisation's zone apply; give it whenever the answer depends on the date.

Write a fact the answer must hold as its number or name, and give several ways for a gap or a question back. A correct answer in unexpected words fails. Read a failure before changing anything.

A `mask` case:

- `path`: `request`, `document` or `phone`;
- `input`, optionally `region`; for `document`, `names` and `columns` about people; for `phone`, `field`;
- `expect`: `gone`, `kept`, or the whole `output`.

A `dedupe` case has `hits` (`id`, `text`) and `expect`: `kept`, `dropped`. A `fault` case has `fault` (`outage`, `timeout`, `stall_first`: the first model stays silent, or `stall_mid`: it goes silent after its first text; ADR 0544), `passages` and `question`. The silent model is given up after a second.

An `ingest` case has a `file` (`name` and either `text` or `base64`) and `expect`: `refusal` (the code the checks must give, `"any"` for one of them, or `null`: it must be read), `contains` (texts the reading keeps, such as every check value of a long table), `absent` (texts it must not make up).

A `retrieve` case has `documents` (`id`, `title`, `markdown`, `org`: `own` or `other`, `readable`, `language`), a `query`, the `viewer` (`person` or `admin`), optionally `revoke` (documents whose access goes after a first search), and `expect`: `found`, `notFound`.
