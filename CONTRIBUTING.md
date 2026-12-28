# Contributing to Academy

Thank you for helping. Academy is in a public **beta**: bug reports, fixes, translations and documentation are the most welcome contributions right now. For a larger change, open an issue first so we can agree on the approach before you build it.

Issues are for contributions and for bugs in the code. Questions about an account, data, billing or support don't go into issues: ask through the support tickets in the portal (**Help → Support tickets**). Security vulnerabilities never go into a public issue; report them as [SECURITY.md](SECURITY.md) says.

## Licence of contributions

Academy is licensed under the [GNU AGPLv3](LICENSE) (`AGPL-3.0-only`), and contributions are accepted under the same licence: what you contribute is licensed to everyone under AGPL-3.0-only, as the rest of the code is. There is no contributor licence agreement and no separate commercial licence (ADR 0178).

The one exception is the n8n node in `integrations/n8n-nodes-academy`, which is MIT; contributions there are MIT.

Sign off every commit to confirm you may contribute it under that licence ([Developer Certificate of Origin](https://developercertificate.org/)):

```bash
git commit -s -m "What the change does"
```

This adds `Signed-off-by: Your Name <you@example.com>` to the message. Only contribute code you wrote yourself or whose licence allows it to be included here; new dependencies must pass `pnpm licences:check`.

## Setting up

Follow [Local development](docs/development.md): Node.js exactly as `.nvmrc` says, with the other versions in `versions.json` ([Agreed versions](docs/development.md#agreed-versions)) (with `npm install -g corepack@0.36.0 && corepack enable`, since Node 26 ships no corepack), pnpm 10, ffmpeg, and Docker for PostgreSQL and Redis (`docker compose up -d`). The defaults in `apps/api/.env.example` and `apps/web/.env.example` work as they are. The developer handbook's [quickstart](docs/developers/quickstart.md) goes on from there to demo data and the first API calls.

## Before you open a pull request

`bash scripts/pre-push-check.sh` checks your change with the agreed Node and pnpm and prints a report (a to e): versions, format, lint, typecheck, and only the tests of the change itself (changed or new test files, the tests next to, importing or naming a changed file; for a changed route the MCP and OpenAPI tests). The pull request's CI runs what else the change reaches, a nightly run on main everything (ADR 0539: one test run per change). `--full` runs CI's steps for the branch here. The single checks:

```bash
pnpm format            # Prettier; CI fails on unformatted code (pnpm format:check)
pnpm lint              # Oxlint
pnpm typecheck
TEST_REDIS_URL=redis://localhost:6379/1 pnpm test   # needs PostgreSQL and Redis from docker compose (Redis databases 13–15 are kept for full test runs: name one only for such a run); the whole suite takes about a quarter of an hour
pnpm licences:check    # after adding or updating a dependency
```

To run only the tests you touched: `pnpm --filter @academy/api exec vitest run test/<name>.test.ts`.

### Format and lint

- **Prettier** formats TypeScript, JavaScript, JSON, CSS and YAML at 120 characters a line
  (`.prettierrc.json`). Markdown and generated files are left out (`.prettierignore`). Let the editor
  format on save; the recommended VS Code extensions are in `.vscode/extensions.json`.
- **Oxlint** (`.oxlintrc.json`) fails on code that is wrong (category `correctness`, an unused disable
  comment too). Some rules are warnings whose number may not grow (`options.maxWarnings`): never raise
  it. A change that removes warnings lowers it to the new count plus 20, a buffer so that one new
  warning does not stop everyone's lint at once (coordinator 03.12.2026); new warnings use the buffer up.
- **Size limits** (`.oxlintrc.size.json`, portal ADR 0461), checked by `pnpm lint` through
  `scripts/size-check.mjs`. They count lines without blank lines and comments; a test file and the helpers in `test/` are held to the file limit only (portal ADR 0569):
  - a file at most 500 lines;
  - a function at most 100 lines (a React component in a `.tsx` file at most 250);
  - complexity at most 20, nesting at most 4 deep, at most 5 parameters.
  The places that were past them already are in `size-baseline.json`. They may only shrink: main's
  nightly run lowers the numbers (`pnpm size:update`, with the other baselines) and puts them up as one
  pull request from `ci/baselines` (ADR 0539); a branch doesn't lower them itself. A new place past a limit, or a listed one that
  grew, fails. Then split the file or the function. Only a person may decide to let one through, by
  editing the baseline in the PR and saying why.
- **Shell, Python, SQL and CSS** (portal ADR 0570), checked by `pnpm lint` through `scripts/lines-check.mjs`:
  a `.sh`, `.bash`, `.py`, `.sql` or `.css` file has at most 500 lines without blank lines and comments. There
  is no baseline: a file past it fails, and is split by topic into parts it loads. Migrations, test fixtures,
  `db/core-schema.sql`, `reports/` and installed or built files are left out.
- **Comments and structure** (portal ADR 0567), checked by `pnpm lint` through `scripts/comment-check.mjs`
  (an Oxlint plugin in `scripts/quality/`, `.oxlintrc.comment.json`) and `scripts/cycle-check.mjs`
  (`.oxlintrc.cycle.json`), on the same code as the size limits:
  - every file starts with a comment that says what it holds;
  - every export has a `/** … */` right above it, of at least three words, that says more than its name.
    Not needed for re-exports, `export default <expression>`, a `…Props` type in a `.tsx` file, and the
    exports Next.js reads by name in its route files (`default`, `metadata`, `GET` …);
  - no code left in comments (delete it, Git keeps it), no comment that only repeats the next line, and
    comments in English;
  - no import circles (type-only imports don't count): move what both files need into a third module;
  - no import from a package's `src/` files: use its entry, `@academy/<package>`;
  - a file over 500 lines including comments and blank lines gets a warning, not an error.
  The gaps from when the checks came are in `comment-baseline.json` and `cycle-baseline.json`. They may
  only shrink, like the size baseline (the nightly run lowers them). New code complies at once, and so does
  code you change: a listed gap in lines your branch changed fails too, so a function you change gets its
  doc comment and a file you change gets its header.
- **Copies in the other repositories** (portal ADR 0568): the console, the site, the fleet and the lab node
  keep exact copies of files from here (scripts, the quality checks, sign-in code, the lab protocol, deploy
  scripts). `copied-to.json` lists them with the hash their copies were taken from, and `pnpm lint` runs
  `scripts/copy-check.mjs`: when you change such a file, the check fails and names the repositories that keep
  a copy. Record the change with `node scripts/copy-check.mjs --update`; after the merge, run
  `node scripts/copy-check.mjs --from <portal checkout>` in each repository named, in a pull request there.
  `node scripts/copy-check.mjs --repos <folder with all checkouts>` shows which copies lag behind.
- **No swallowed errors in the API** (ADR 0667), checked by `pnpm lint` through
  `scripts/swallow-check.mjs` and oxlint's `eslint/no-empty` (an error in `apps/api/src`): a `.catch` whose handler
  drops its error and gives back a literal (`() => {}`, `() => null`, `() => []` …) and an empty `catch {}` fail.
  Use the handlers of `apps/api/src/logging/ignored.ts` with a stable key and the reason (`warnIgnored`,
  `debugIgnored`, `unreadBody`), or handle the failure: pass it on, note it on its job, or say it at `error` with
  `failedWith` / `reportFailure`. A place that is right as it is says why: `// swallow-ok: <why>`.
- An exception names its reason: `// oxlint-disable-next-line <rule> -- <why>`.
- **Robust tests** (ADR 0518): a test checks behaviour, not the wording or internals of Node or a
  library (an SQLSTATE or `err.code`, not the message text); it uses no real clock (a fixed time, or
  the expectation worked out from the same clock as the code), no chance and no assumed order. A patch
  update must not turn tests red by the row. `pnpm lint` runs `scripts/clock-check.mjs`: a test that
  takes the year, month, day or hour of the real clock (`getUTCMonth()`, `toISOString().slice(0, 10)`,
  `date_trunc('month', now())`, `current_date` …) fails unless its file fixes the time
  (`vi.setSystemTime`) or the line says why it is right: `// fixed clock: <why>`. The places from before
  the check are in `clock-baseline.json` and may only shrink (`pnpm clock:update`). In a test on a fixed
  clock (`atInstant`, fake timers) an `insert into t (…)` must give every column whose default is `now()`
  (`created_at` and `updated_at` aside) a time of that clock, or say why not: the database fills it from the
  real clock otherwise (portal #123).
  `pnpm lint` also runs `scripts/wording-check.mjs` (ADR 0532): a line that checks a message (`toThrow`,
  `toMatch`, `toContain`, `.message`, `.test(`, `.includes(`) with the words of Postgres, Node, OpenSSL or
  the fetch client ("permission denied", "violates", "socket hang up", "ECONNRESET" …) fails; check the
  code instead (SQLSTATE and `constraint_name`, `err.code`, the provider's code). Words that are right on
  purpose, such as a stand-in's own answer, say why: `// own words: <why>`. `wording-baseline.json` starts
  empty and may only shrink (`pnpm wording:update`).
  `pnpm lint` also runs `scripts/eol-check.mjs` (ADR 0537): every text file is stored with LF
  (`.gitattributes`: `* text=auto eol=lf`); a file stored with CRLF fails, fix it with `git add --renormalize <file>`.
  `pnpm lint` also runs `scripts/zone-check.mjs` (ADR 0535): a calendar boundary in the API's source names its zone
  (`apps/api/src/time/`: `periodOf`, `localDay`, `endOfLocalDay`, the SQL of `time/sql.ts`) instead of
  `current_date`, a two-argument `date_trunc`, `toISOString().slice(0, 7|10)`, local Date getters or `toLocale*String`
  without a `timeZone`; a place right on purpose says `// zone: operation|customer|company|utc – <why>`. The baseline
  `zone-baseline.json` may only shrink; a change that fixes a place leaves it as it is (fewer places than allowed
  pass), and the nightly baseline pull request lowers it for all changes at once, so changes don't clash over it.
  A test waits for the event it expects (`expect.poll`, an awaitable), not for a fixed time; and it uses no
  real network: `test/network-guard.ts` refuses every lookup of an outside name (`ACADEMY_TEST_NETWORK=watch` only lists them).
- **The help explains every function** (ADR 0489), checked by `apps/web/src/help/coverage.test.ts`:
  every button, field, tab and menu entry of the app (a short English text of the catalog, see
  `apps/web/src/help/coverage.ts`) is named in the learners', trainers' or administrators' handbook,
  with what it does. A new label nobody explains fails; explain it in the handbook page of its screen.
  The labels unexplained when the check began are in `apps/web/src/help/coverage-baseline.json`. It may
  only shrink: once a listed label is explained, `UPDATE_HELP_COVERAGE=1 pnpm --filter @academy/web
  exec vitest run src/help/coverage.test.ts` takes it out. Only a person may let a new one through, by
  adding it there in the PR and saying why.
- The commit that formatted the whole repository is in `.git-blame-ignore-revs`; run
  `git config blame.ignoreRevsFile .git-blame-ignore-revs` once so `git blame` skips it.
- ESLint is not used: typescript-eslint does not support TypeScript 7.

The API tests run one file after the other unless `API_TEST_WORKERS` says how many workers to use (CI uses 4, ADR 0360). Each worker gets a copy of the test database and the next Redis database number, so a parallel run needs that many free Redis databases from `TEST_REDIS_URL`'s number on.

CI skips the API suite for a pull request that changes only the web app, the docs or the deploy scripts ([docs/deploy.md](docs/deploy.md#what-ci-runs)). A test or source file in `apps/api` that reads a file outside it goes into `scripts/ci-changes.mjs`.

Some files are generated, and a test fails while they are out of date. Regenerate them when you change what they describe:

| You changed | Run | It updates |
|---|---|---|
| a setting in `apps/api/src/config.ts` | `pnpm --filter @academy/api config:doc` | `docs/configuration.md` |
| an MCP tool | `pnpm --filter @academy/api mcp:tools-doc` | `docs/mcp-tools.md` |
| an ADR in `docs/adr/` | `pnpm docs:adr-index` | `docs/adr/README.md` |
| a route of the automation API, or a schema it uses | `UPDATE_OPENAPI_DOC=1 pnpm --filter @academy/api exec vitest run test/openapi.test.ts` | `docs/integrations/openapi-v1.json` (the docs site's API reference) |

**Interfaces need a changelog entry.** A pull request that changes what other systems rely on (a route, field, scope or error code of the automation API, a webhook event or payload, OAuth, SCIM, a stable MCP tool marked ★, an endpoint of LTI, SCORM, cmi5 or xAPI) adds an entry to [docs/changelog.md](docs/changelog.md) in the same pull request, with the date and what integrators have to do. A deprecation names the date from which the old way stops, at least 12 months ahead. Without the entry the pull request is not merged.

## How the code is written

- **Read the neighbouring code first** and write the same way: its naming, comment density and idiom. Prettier formats the code and Oxlint checks it ("Format and lint" below).
- **Where code goes:** [apps/api/README.md](apps/api/README.md) and [apps/web/README.md](apps/web/README.md) (ADR 0462). Oxlint rejects an import from another area's `routes.ts`.
- **API:** a module per area in `apps/api/src/modules/`, request and response shapes in `packages/contracts` (zod), checked with `parseBody`. Every table holding an organisation's data has row-level security; tests in `apps/api/test/` run against a real PostgreSQL.
- **Database changes** are new files in `apps/api/migrations/`, numbered after the highest one there. Never edit a migration that has been merged. Every new migration says in its first lines whether the code running now survives it (ADR 0427):
  - `-- deploy: expand`: new tables, nullable columns or ones with a default, new indexes, functions or policies, data added. It may go out at any time, and a deploy that fails goes back to the old code only.
  - `-- deploy: contract`: a drop, a rename, a new `not null`, a changed type, deleted data (with `-- backup before:`), narrower rights. It goes out only during a locked maintenance window, and a deploy that fails also puts the database back.
  - To rename or remove something without a window, split it: expand first (the code writes both and reads the new), then contract in a later window. `node scripts/release/migration-classes.mjs --check` (also a CI step) finds a migration without its class.
- **Web:** Next.js App Router in `apps/web`. Every text a person sees goes through the message files in `apps/web/src/lib/i18n/messages/`, in all six languages (en, de, fr, es, it, et; `packages/contracts/src/languages.ts`): a test fails when one is missing. If you can't write a language, put the English text there and say so in the pull request.
  - `apps/web/src/lib/i18n/translation/lock.json` keeps the English each translation was made for, sorted by key (ADR 0560). After adding or changing texts, run `pnpm i18n:lock`: it sorts the file and adds the entries of new texts. For texts whose English you changed and translated anew: `pnpm i18n:lock --keys <namespace>.<path>,…`. For removed texts: `pnpm i18n:prune`.
  - `apps/api/test/i18n-open-texts.test.ts` fails while a language has a text a translation run would still send (new, or its English changed since the lock), an override in `translation/overrides/<locale>.json` written for an earlier English, or an override whose text the catalog doesn't have. Write the text by hand into the override for the English as it is (its `source` is the English's hash), or run `pnpm i18n:translate --locale <locale>`; `pnpm i18n:translate --locale <locale> --dry` counts the open texts per namespace and names the outdated overrides in its report, without a key.
  - A conflict in `lock.json` when you merge main: take main's file, then let the script add your entries again, and `git add` the file:
    `git checkout --theirs apps/web/src/lib/i18n/translation/lock.json && pnpm i18n:lock` (plus `--keys` as above). A conflict in `translation/overrides/<locale>.json` is resolved by hand (keep both sides' entries), then `pnpm i18n:lock` sorts it.
- **MCP:** a new API route needs an MCP tool with the same rights, or an exclusion saying why it has none; the coverage test in `apps/api/test/mcp.test.ts` checks it ([docs/mcp.md](docs/mcp.md)).
- **Decisions** that change how something works get an ADR in `docs/adr/` with the next free number; an ADR that changes an earlier one says so in its header (`Changes:`, `Replaces:`).
- **Documentation:** the handbooks for learners, trainers and organisations are Markdown in `apps/docs/src/content/docs/en/<handbook>/`, in English for the beta (ADR 0274); the portal's Help and the docs site read the same files. The guides for servers and developers stay in `docs/`, and the docs site copies them in when it is built (`apps/docs/src/repo-docs.mjs` lists them). A new screen gets its page in exactly one handbook (ADR 0274).
- **Commit messages** say what the change does for the people using it, in a full sentence.

## After the merge

This repository is exported from the maintainers' own Git server once per release. A pull request merged here is carried over there and comes back with the next export, with your authorship and sign-off kept ([the open-source projects](docs/open-source.md#where-development-happens)).

## Reporting security issues

Please don't open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).
