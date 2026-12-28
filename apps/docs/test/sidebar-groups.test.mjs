// The handbooks' sidebar groups (src/sidebar-groups.mjs, ADR 0274): every page in exactly one group.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { REPO_DOCS } from "../src/repo-docs.mjs";
import { GROUPS, pagesOf, sidebarItems } from "../src/sidebar-groups.mjs";

test("every page of a grouped handbook stands in exactly one group, and every group's page exists", () => {
  // operate, develop and administer are copied in at build time (scripts/copy-repo-docs.mjs): only their
  // start pages are in the repository, so only the committed handbooks are checked whole here; operate
  // against its list and administer against the console's snapshot below.
  for (const handbook of ["learn", "teach", "manage"]) {
    const pages = pagesOf(handbook);
    const named = GROUPS[handbook].flatMap((g) => g.pages);
    assert.deepEqual(new Set(named).size, named.length, `${handbook}: a page in two groups`);
    for (const page of pages) assert.ok(named.includes(page), `${handbook}/${page || "index"} is in no group`);
    for (const page of named)
      assert.ok(pages.includes(page), `${handbook}: the group names ${page}, which doesn't exist`);
  }
});

test("a page no group names still shows, under More", () => {
  const items = sidebarItems("learn");
  assert.ok(!items.some((g) => g.label === "More"), "learn has a page without a group");
  assert.deepEqual(items[0], {
    label: "Getting started",
    items: [
      "learn",
      "learn/first-steps",
      "learn/sign-in",
      "learn/catalog",
      "learn/home",
      "learn/my-learning",
      "learn/search",
    ],
  });
});

test("every page of Run a server stands in exactly one group, and every group's page is on the list", () => {
  const pages = ["", ...REPO_DOCS.filter((d) => d.handbook === "operate").map((d) => d.slug)];
  const named = GROUPS.operate.flatMap((g) => g.pages);
  assert.equal(new Set(named).size, named.length, "operate: a page in two groups");
  for (const page of pages) assert.ok(named.includes(page), `operate/${page || "index"} is in no group`);
  for (const page of named) assert.ok(pages.includes(page), `operate: the group names ${page}, which isn't listed`);
});

test("every page of the console's handbook in the snapshot stands in exactly one group of administer", () => {
  const dir = fileURLToPath(new URL("../snapshots/console/docs/handbooks/platform/en/", import.meta.url));
  const pages = [
    "",
    ...readdirSync(dir)
      .filter((f) => /^[a-z0-9-]+\.md$/.test(f)) // a chapter (<page>.<chapter>.section.md) is part of its page
      .map((f) => f.slice(0, -3)),
  ];
  const named = GROUPS.administer.flatMap((g) => g.pages);
  assert.equal(new Set(named).size, named.length, "administer: a page in two groups");
  for (const page of pages) assert.ok(named.includes(page), `administer/${page || "index"} is in no group`);
  for (const page of named) assert.ok(pages.includes(page), `administer: the group names ${page}, which doesn't exist`);
});
