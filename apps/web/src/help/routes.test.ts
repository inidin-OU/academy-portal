import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN_PARTS, ADMIN_SECTIONS, adminHref } from "@/lib/admin-parts";
import { helpFor } from "@/lib/help-for";
import { HANDBOOKS, headingsOf, type Handbook, type HandbookId } from "./handbooks";
import { loadHandbook } from "./load";
import { placeOf } from "./place";

/**
 * Every screen has help that opens (help audit H16, ADR 0498): the header's "Help for this page" of each
 * route leads, for every combination of roles, to a page of a handbook that person is shown, and the
 * help opens exactly that page (and part), not another handbook's start page of the same name (#learners).
 * Naming a label somewhere in the handbooks (coverage.test.ts) doesn't show that.
 */

const APP = join(process.cwd(), "src/app/(app)");

/** Screens without help of their own, with the reason. */
const NO_HELP: Record<string, string> = {
  "/admin": "forwards to a part of the administration",
  "/admin/[part]": "each part has its help, checked under its own address below",
  "/help": "the help itself",
  "/knowledge": "moved to /admin/knowledge",
  "/mentor": "opens the companion over the start page",
  "/retention": "moved to /admin/retention",
};

/** The app's routes: every folder with a page.tsx, as an address (/author/[courseId]). */
function routes(dir = APP, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...routes(path, `${prefix}/${name}`));
    else if (name === "page.tsx") out.push(prefix || "/");
  }
  return out;
}

const ROLES = [
  { teaches: false, manages: false },
  { teaches: true, manages: false },
  { teaches: false, manages: true },
  { teaches: true, manages: true },
];

/** The handbooks the help shows for the roles, as help/page.tsx loads them. */
const shownFor = (r: { teaches: boolean; manages: boolean }): HandbookId[] =>
  HANDBOOKS.filter((h) => h === "learn" || (h === "teach" && r.teaches) || (h === "manage" && r.manages));

let books: Record<HandbookId, Handbook>;
beforeAll(() => {
  books = Object.fromEntries(HANDBOOKS.map((id) => [id, loadHandbook(id)])) as Record<HandbookId, Handbook>;
});

/** What the help opens for a "/help#…" target, for someone shown these handbooks. */
function opens(target: string, shown: HandbookId[]) {
  const loaded = Object.fromEntries(shown.map((id) => [id, books[id]]));
  const hash = target.replace(/^\/help/, "");
  const [page = "", part] = hash.replace(/^#/, "").split("/");
  return { want: { page, part }, got: placeOf(hash, loaded) };
}

describe("every screen's help opens its page for every role (ADR 0498)", () => {
  it("gives each screen a help page, or says why not", () => {
    const missing = routes()
      .filter((r) => !(r in NO_HELP))
      .filter((r) => ROLES.every((roles) => !helpFor(r.replace(/\[[^\]]+\]/g, "x"), roles)));
    expect(missing, "add the screen to apps/web/src/lib/help-for.ts, or to NO_HELP with the reason").toEqual([]);
  });

  it("gives each part and topic of the administration a help page", () => {
    const missing = ADMIN_PARTS.flatMap((part) =>
      (ADMIN_SECTIONS[part] ?? [""]).filter((s) => !helpFor(adminHref(part), ROLES[2]!, s)).map((s) => `${part}#${s}`),
    );
    expect(missing).toEqual([]);
  });

  it("opens exactly the page and part named, in a handbook the person is shown", () => {
    const wrong: string[] = [];
    const screens: [route: string, path: string, hash: string][] = [
      ...routes().map((r): [string, string, string] => [r, r.replace(/\[[^\]]+\]/g, "x"), ""]),
      ...ADMIN_PARTS.flatMap((part) =>
        (ADMIN_SECTIONS[part] ?? [""]).map((s): [string, string, string] => [
          `${adminHref(part)}#${s}`,
          adminHref(part),
          s,
        ]),
      ),
    ];
    for (const [route, path, hash] of screens) {
      for (const roles of ROLES) {
        const target = helpFor(path, roles, hash);
        if (!target) continue;
        const { want, got } = opens(target, shownFor(roles));
        const page = got ? books[got.book].pages.find((p) => p.id === got.page) : undefined;
        const partOk = !want.part || (page && headingsOf(page.markdown).some((h) => h.id === want.part));
        if (!got || got.page !== want.page || !page || !partOk)
          wrong.push(
            `${route} ${JSON.stringify(roles)} → ${target} opens ${got ? `${got.book}/${got.page}` : "nothing"}`,
          );
      }
    }
    expect(wrong).toEqual([]);
  });

  it("opens the administrators' page Learners at #learners, and the learners' handbook for the others (H02)", () => {
    expect(opens("/help#learners", ["learn", "manage"]).got).toEqual({
      book: "manage",
      page: "learners",
      part: undefined,
    });
    expect(opens("/help#learners", ["learn"]).got).toEqual({ book: "learn", page: "" });
    expect(opens("/help#trainers", ["learn", "teach"]).got).toEqual({ book: "teach", page: "" });
  });

  it("has help for the learners' own skills and evidence in their handbook (H03)", () => {
    const learner = ROLES[0]!;
    expect(helpFor("/development", learner)).toBe("/help#my-skills");
    expect(helpFor("/evidence", learner)).toBe("/help#my-evidence");
  });
});
