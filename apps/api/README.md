# The portal's API (`apps/api`)

Fastify 5 and TypeScript, one process with many areas, a "modular monolith". This page tells you
where code lives and how to add to it. Why the parts are as they are is in
[docs/architecture.md](../../docs/architecture.md) and the
decisions by topic. The rules below are decided in
ADR 0462.

## Where things are

```
src/app.ts            builds the server: one call per route group, in a fixed order
src/register/         the route groups: plugins and sign-in first, then every area's routes (app.register)
src/main.ts           starts it; src/services.ts makes the shared services and starts the workers
src/config.ts         every setting, read and checked once at start (docs/configuration.md lists them)
src/errors.ts         HttpError, notFound(), forbidden(), parseBody(): how a route says no
src/db/client.ts      the database: withTenant() runs a request's queries under row-level security
src/auth/             sign-in, sessions, app.authenticate, requirePermission(), the roles
src/events/outbox.ts  appendEvent(): a domain event in the same transaction as the change
src/modules/<area>/   an area's HTTP side and its own rules (courses, live, teams, ...)
src/<area>/           building blocks that several areas, workers or the MCP use
                      (billing, kits, labs, payments, ai, knowledge, compliance, ...)
migrations/           SQL migrations, numbered; never edit one that is merged
test/                 tests against a real PostgreSQL and Redis (one file per area or feature)
scripts/              developer tools (config:doc, mcp:tools-doc, i18n, seeding)
```

`src/modules/<area>` and `src/<area>` can have the same name, for example `modules/billing` (its
routes) and `billing/` (plans, subscriptions, usage, which the routes, the workers and the console's
platform jobs all use). That is on purpose: the HTTP side is in `modules`, and what is used from
more than one place is outside it.

## What an area's folder holds

```
src/modules/<area>/
  routes.ts            registers the routes: <area>Routes(app, deps)
  <part>-routes.ts     the routes of a part, once routes.ts gets long (e.g. live/attendance-routes.ts)
  <topic>.ts           the area's rules: plain functions that take sql (or a transaction) and data
  repo.ts              its SQL, when there is a lot of it (e.g. organisation/repo.ts, live/repo.ts)
```

A route is thin. It parses the input with a zod schema (`parseBody`, `Params.parse`), checks rights
with `preHandler`, calls the area's rules and returns the answer. This is the shape, simplified from
`modules/badges/routes.ts`:

```ts
export async function badgeRoutes(app: FastifyInstance, { sql, config }: { sql: Sql; config: Config }) {
  app.get("/v1/me/badges", { preHandler: [app.authenticate] }, async (req) => {
    const rows = await withTenant(sql, { tenantId: req.user.tid }, (tx) => listBadges(tx, req.user.sub));
    return { badges: rows.map((b) => toSummary(b, config)) };
  });
}
```

Rules for new code:

1. **The rules of an area are not in a route closure.** A function defined inside `<area>Routes` can
   neither be tested on its own nor used elsewhere. Put it at the top level of a `<topic>.ts` file.
2. **Never import from another area's `routes.ts` or `*-routes.ts`.** If two areas need a function,
   it moves into the owning area's `<topic>.ts` (or into `src/<area>/`, when workers or the MCP need
   it too). Oxlint checks this (`no-restricted-imports`). The files that do it today are listed in
   `.oxlintrc.json` and may only get fewer.
3. **SQL that a route writes inline is fine while it is a line or two.** More than that goes into
   `repo.ts` or a `<topic>.ts` function with a name that says what it reads or changes.
4. **Every query on an organisation's data runs in `withTenant`.** Row-level security then decides
   what it sees. A query without it is for platform tables or a reasoned exception, and it says so in
   a comment.
5. **A change and its event are one transaction:** `appendEvent(tx, ...)` inside the same
   `withTenant` call.
6. **Errors are `HttpError`s** with a stable code (`notFound("course")`,
   `new HttpError(409, "kit_job_running", "…")`). The web app translates the code
   (`errors.<code>` in its messages).
7. **Size:** a file stays under 500 lines and a function under 100 (`pnpm lint` checks it, ADR 0461).
   A big `routes.ts` is split into `<part>-routes.ts` files, each registered by `routes.ts` or a group in `src/register/`.

## Adding an area

1. **Contracts:** request and response schemas in `packages/contracts/src/<area>.ts` (zod), exported
   from its index. The web app uses the same types.
2. **Database:** a migration in `migrations/` (claim the number first; see CONTRIBUTING). Give every
   table with an organisation's rows `tenant_id` and a row-level security policy, with the grants to
   `academy_app`, and give the migration its class line (`-- deploy: expand`).
3. **Rules:** `src/modules/<area>/<topic>.ts`, as plain functions.
4. **Routes:** `src/modules/<area>/routes.ts`, registered in its group in `src/register/` next to its neighbours.
5. **Rights:** use `requirePermission(...)`, or a check in the rules for rights on one object. Add a
   test that a role without the right gets 403.
6. **MCP:** a new route needs an MCP tool with the same rights, or an exclusion with the reason
   (`test/mcp.test.ts` checks it).
7. **Tests:** `test/<area>.test.ts`, through `createTestApp()` and `app.inject` (see `test/helpers.ts`, its parts by topic in `test/helpers/`).
   Name each test after the behaviour.
8. **Docs:** the matching page in the handbook (`apps/docs/src/content/docs/en/`), an ADR for a
   decision, and `docs/changelog.md` when an interface of the automation API changes.

## Workers

Background work starts in `startWorkers` in `src/services.ts`, which only calls the job functions in
`src/jobs/` in a fixed order: one file per area (billing, knowledge, labs, trainings, …) with its
timers, plus `consumers.ts` (the Redis-stream consumers), `settings.ts` (the settings readers) and
`stop.ts` (`stopWorkers`, the shutdown in its order). A new timer goes into its area's job file, which
calls the work in `src/<area>/` or `src/modules/<area>/`; start it from `startWorkers` and stop it in
`stop.ts`. A job never imports from a `routes.ts`.

## Tests

`pnpm --filter @academy/api test` runs all of them, which takes long. Locally, run only the files you
touched through the repository's `.claude/local-test.sh`; CI runs the rest (CONTRIBUTING, "Before you
open a pull request").
