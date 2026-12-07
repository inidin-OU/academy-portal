# Handbooks

One handbook per role (ADR 0274): `learn` (learners), `teach` (trainers), `manage` (an organisation's
roles), `operate` (self-hosters) and `develop` (developers). The platform team's handbook lives in
the admin console's repository.

`operate` and `develop` are the repository's guides in `docs/` (and `CONTRIBUTING.md`), copied in by
the build (`apps/docs/scripts/copy-repo-docs.mjs`, list in `apps/docs/src/repo-docs.mjs`): edit them
there. Only their start pages (`index.md`) live here; the copies beside them are not committed.

    apps/docs/src/content/docs/en/<handbook>/<page>.md

The folder is Starlight's fixed content folder; the portal's in-app help reads the same files.

- A page is plain Markdown with front matter (`title`, `sidebar.order`), so the docs site
  (`apps/docs`) and the portal's in-app help read the same file.
- Pictures are `/help/<name>.jpg`, the screenshots in `apps/web/public/help`
  (`apps/web/scripts/help-screenshots.mjs`); the docs site copies them when it builds.
- Tips are `:::tip` blocks.
- `en/index.md` is the docs site's start page.

These files are the source: edit the Markdown here. The portal's Help (`/help`) shows `learn`,
`teach` and `manage` by the person's roles; it gets them from `/help-content/en/<handbook>`,
made when the web app is built (`apps/web/src/help/load.ts`).

- The handbooks are English only for the beta and the first release (ADR 0274); translations come later.
- The file name is the page's anchor: `/help#my-courses` opens `my-courses.md` in the portal.
  Renaming a page breaks links to it from the portal's screens.
- `apps/web/src/help/load.test.ts` checks that every page loads, every picture exists and every
  `/help#…` link of a screen has its page.
