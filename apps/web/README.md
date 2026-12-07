# The portal's web app (`apps/web`)

Next.js 16 with the App Router, React 19 and Tailwind. It talks only to the portal's API
(`NEXT_PUBLIC_API_URL`). This page tells you where code lives and how to add to it. The rules are
decided in ADR 0462.

## Where things are

```
src/app/(app)/<area>/     the signed-in portal, one folder per area (courses, live, lab, admin, ...)
src/app/o/[slug]/         an organisation's own public pages
src/app/<page>/           sign-in, sign-up, legal pages and other pages outside the shell
src/components/ui.tsx     the shared building blocks: Button, Field, Input, Select, Card, Badge,
                          PageHeading, ErrorText
src/components/<area>/    an area's components (live-room, lab, presentations, studio, ...)
src/components/*.tsx      older components not yet in an area folder
src/lib/api.ts            the client of the API: api.<method>(token, ...)
src/lib/auth.tsx          useAuth(): the session, sign-in and sign-out
src/lib/i18n/             useI18n() and the message files of the six languages
src/lib/use-error-text.ts useErrorText(): an error from the API as a translated sentence
```

## Rules for new code

1. **A new component goes into its area's folder** (`components/<area>/`), and a new area gets one.
   The root of `components/` only shrinks: when you change an old root component for real, move it
   into its area. A component that only one page uses may live next to that page, in its `app/` folder.
2. **Build from `ui.tsx`.** Use `Button`, `Field`, `Input`, `Card` and the rest instead of your own
   markup and classes, so that pages look and behave alike (focus, dark mode, the organisation's
   colours).
3. **Every text through `t("…")`.** The keys live in `lib/i18n/messages/<language>/`, in all six
   languages; a test fails when one is missing. API errors are worded by `errorText(err)` from their
   `errors.<code>` key.
4. **Load data in one place.**
   - A component loads with one effect. It checks that it is still the request it started (a
     `cancelled` flag, or `AbortController`) and puts errors through `errorText`.
   - When two components load the same thing, the effect becomes a hook `use<Thing>()` in the area's
     folder.
   - Pass the session by `useAuth()` in the component that needs it, not as a `token` prop through
     several levels.
5. **Hook dependencies are complete.** Oxlint's `react/exhaustive-deps` is an error.
   - `errorText` and `t` belong in the array. `useErrorText()` and `useLiveErrorText()` keep the
     same function for the life of a component, so they never cause an extra run.
   - Where a hook is meant to run only on some values, the exception sits directly above the
     dependency array with the reason:
     `// eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mounting: …`.
   - A callback that an effect must call with the latest values is a `useEffectEvent`.
6. **The API client:** a new endpoint is a method in `lib/api.ts`, in its area's section, with types
   from `@academy/contracts`. Don't call `fetch` on the API yourself.
7. **Size:** a component stays under 250 lines and a file under 500 (`pnpm lint` checks it,
   ADR 0461). The way to split a big component:
   - its loading and state into hooks (`use<Thing>`);
   - pure calculations into a plain function with a unit test;
   - the parts of the page into their own components.

## Adding a page

1. `src/app/(app)/<area>/page.tsx`. It renders the shell's `PageHeading` and the area's component
   from `components/<area>/`.
2. The menu entry and its rights: the page register `lib/nav/routes.ts` (page lists and the guard),
   the menu build `lib/nav/build-sections.ts` (both with tests), its icon in `components/nav/icons.tsx`,
   and `lib/roles.ts`. The API checks the rights again, so the menu only hides what a person can't use.
3. The texts in all six languages.
4. The page in exactly one handbook (`apps/docs/src/content/docs/en/<handbook>/`), and a `help-for`
   entry when the page has a help link. The page explains every button, field and tab of the screen:
   `src/help/coverage.test.ts` fails on a label no handbook names (ADR 0489).
5. Tests: pure logic in `src/**/*.test.ts` (`.test.tsx` for components) with Vitest.

## Tests

`pnpm --filter @academy/web test` runs the unit tests (fast). `pnpm --filter @academy/web typecheck`
checks the types.
