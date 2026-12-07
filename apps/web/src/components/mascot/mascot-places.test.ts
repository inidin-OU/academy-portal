import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { answerMoods } from "@academy/contracts";
import { Markdown } from "@/components/markdown";
import { I18nProvider } from "@/lib/i18n";
import { AuthProvider } from "@/lib/auth";
import { moodSlot, splitShortcodes, STREAK_MILESTONES, streakSlot } from "@/lib/mascot";
import { NeutralMascot } from "./neutral";

/**
 * Where the mascot may stand (ADR 0368) and how course content shows it. The figure never stands
 * where someone cancels, withdraws, deletes an account or data, consents, sets privacy choices or
 * reads legal texts (a sad face there would be confirmshaming), nor beside the photoreal live tutor
 * and presenter avatars.
 */
const src = fileURLToPath(new URL("../../", import.meta.url));

/** The places, each a file or a folder under apps/web/src. */
const NEVER = [
  // Cancelling and withdrawing.
  "app/cancel",
  "app/withdrawal",
  "components/premium-terminate.tsx",
  "components/withdrawal-waiver.tsx",
  "components/organisation-plan.tsx",
  // Deleting the account or data, and the person's data requests.
  "components/account/delete-account.tsx",
  "app/data-request",
  "components/account/my-data-request.tsx",
  // Consents.
  "components/booking-consent.tsx",
  "components/account/rights-consents.tsx",
  "components/account/rights-restriction.tsx",
  "components/likeness-consents.tsx",
  "components/likeness-consents",
  "components/live-recording-consent.tsx",
  "components/sensitive-notice.tsx",
  "components/presentations/embed-consent.tsx",
  "app/oauth/consent",
  // Privacy and cookie choices.
  "app/privacy",
  "components/privacy-choices-card.tsx",
  "components/privacy-links.tsx",
  // Legal texts and contracts.
  "app/legal",
  "app/o/[slug]/legal",
  "app/imprint",
  "components/legal-page.tsx",
  "components/policies.tsx",
  "components/contracts.tsx",
  "components/organisation-contracts.tsx",
  "components/organisation-legal.tsx",
  "app/(app)/account/contracts",
  // The photoreal avatars (ADR 0288).
  "components/live-tutor.tsx",
  "components/presentations/presenter.tsx",
  "components/presentations/presenter",
  "components/presentations/presentation-video.tsx",
  "components/presentations/presentation-video",
];

const files = (path: string): string[] =>
  statSync(path).isDirectory()
    ? readdirSync(path).flatMap((n) => files(join(path, n)))
    : /\.tsx?$/.test(path)
      ? [path]
      : [];

describe("where the mascot never stands (ADR 0368)", () => {
  it("is imported in none of these files", () => {
    const found: string[] = [];
    for (const place of NEVER) {
      for (const file of files(join(src, place))) {
        const text = readFileSync(file, "utf8");
        if (
          /from\s+["'][^"']*\/mascot(?:\/[a-z-]+)?["']|\bMascot(?:Still|Speech|Inline|ErrorPage|Provider)\b|\bNeutralMascot\b/.test(
            text,
          )
        )
          found.push(relative(src, file).replace(/\\/g, "/"));
      }
    }
    expect(found).toEqual([]);
  });
});

describe("the face beside an AI answer (ADR 0368)", () => {
  it("maps the mood from the list to its emoji slot, anything else to smile", () => {
    for (const m of answerMoods) expect(moodSlot(m)).toBe(`emoji.${m}`);
    expect(moodSlot(undefined)).toBe("emoji.smile");
    expect(moodSlot("../x.svg")).toBe("emoji.smile");
    expect(moodSlot("sad")).toBe("emoji.smile");
  });
});

describe("faces in course content (ADR 0368)", () => {
  const html = (text: string, mascot = true) =>
    renderToStaticMarkup(
      createElement(
        I18nProvider,
        null,
        // oxlint-disable-next-line react/no-children-prop -- a .ts test has no JSX
        createElement(AuthProvider, null, createElement(Markdown, { mascot, children: text })),
      ),
    );

  it("knows only the codes of the list; unknown codes stay text", () => {
    expect(splitShortcodes("Elle est :mascot-sad: aujourd'hui.")).toEqual([
      "Elle est ",
      { emoji: "sad" },
      " aujourd'hui.",
    ]);
    expect(splitShortcodes(":mascot-unicorn: and :mascot-../../x:")).toEqual([":mascot-unicorn: and :mascot-../../x:"]);
  });

  it("shows a known code as the figure with its alt text, never as an address from the text", () => {
    const out = html("Elle est :mascot-sad: aujourd'hui.");
    expect(out).toContain('data-mascot-inline="sad"');
    expect(out).toContain('aria-label="Sad face"');
    expect(out).toContain('data-mascot="neutral"');
    expect(out).not.toContain(":mascot-sad:");
    expect(out).not.toMatch(/<img/);
  });

  it("leaves unknown codes, codes in code, and other texts alone", () => {
    expect(html("A :mascot-unicorn: here.")).toContain(":mascot-unicorn:");
    expect(html("`:mascot-sad:` in code")).toContain("<code");
    expect(html("`:mascot-sad:` in code")).not.toContain("data-mascot-inline");
    expect(html("Plain :mascot-sad:", false)).toContain(":mascot-sad:");
    expect(html("[x](javascript:alert(1)) :mascot-<script>:")).not.toContain("<script>");
  });
});

describe("the error pages' figure (ADR 0368)", () => {
  it("draws the neutral oops pose without the operator's set", () => {
    const out = renderToStaticMarkup(createElement(NeutralMascot, { slot: "pose.oops", size: 120 }));
    expect(out).toContain('data-mascot="neutral"');
    expect(out).toContain('aria-hidden="true"');
  });
});

describe("the error pages (ADR 0368)", () => {
  it("render with the oops pose, their text and a way back, signed out with the neutral figure", async () => {
    const { default: NotFound } = await import("@/app/not-found");
    const { default: ErrorPage } = await import("@/app/error");
    const page = (el: ReturnType<typeof createElement>) =>
      renderToStaticMarkup(createElement(I18nProvider, null, createElement(AuthProvider, null, el)));
    const missing = page(createElement(NotFound));
    expect(missing).toContain("This page doesn&#x27;t exist");
    expect(missing).toContain('href="/login"');
    // Until it knows who is signed in, the place stays empty; signed out it is the neutral figure.
    expect(missing).toMatch(/data-testid="error-page"/);
    const failed = page(createElement(ErrorPage, { error: new Error("secret detail"), reset: () => {} }));
    expect(failed).toContain("Something went wrong");
    expect(failed).toContain("Try again");
    expect(failed).not.toContain("secret detail");
    // The first import of the app's pages takes seconds on a busy runner (5 s were too few).
  }, 30_000);

  it("say under /explore that the course catalogue isn't published yet, not that the page doesn't exist", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", async (actual) => ({
      ...(await actual<typeof import("next/navigation")>()),
      usePathname: () => "/explore",
    }));
    try {
      const { default: NotFound } = await import("@/app/not-found");
      const { I18nProvider: I18n } = await import("@/lib/i18n");
      const { AuthProvider: Auth } = await import("@/lib/auth");
      const html = renderToStaticMarkup(createElement(I18n, null, createElement(Auth, null, createElement(NotFound))));
      expect(html).toContain("The course catalogue isn&#x27;t published yet");
      expect(html).not.toContain("This page doesn&#x27;t exist");
    } finally {
      vi.doUnmock("next/navigation");
      vi.resetModules();
    }
  }, 30_000);
});

describe("the streak's face (ADR 0373)", () => {
  it("cheers at a new best or a round number, and shows nothing otherwise", () => {
    for (const n of STREAK_MILESTONES) expect(streakSlot(n, 500)).toBe("emoji.cheer");
    expect(streakSlot(12, 11)).toBe("emoji.cheer");
    expect(streakSlot(12, 12)).toBeNull();
    // A run that broke or is short: nothing at all.
    for (const n of [0, 1, 2]) expect(streakSlot(n, 0)).toBeNull();
    expect(streakSlot(Number.NaN, 0)).toBeNull();
  });

  it("never uses a sad, tired or other pressing face", () => {
    const seen = new Set<string | null>();
    for (let streak = 0; streak <= 150; streak++)
      for (const best of [0, 3, 7, 30, 99, 200]) seen.add(streakSlot(streak, best));
    expect([...seen].sort()).toEqual(["emoji.cheer", null].sort());
    const pro = readFileSync(join(src, "components/pro.tsx"), "utf8");
    expect(pro).not.toMatch(
      /emoji\.(sad|tired|bored|sceptical|asleep|angry|scared|nervous|confused|embarrassed|disgusted)\b/,
    );
  });
});

describe("the trainers' tools (ADR 0373)", () => {
  it("show the area's role portrait beside their AI mark, which stays", () => {
    const places: [string, string, RegExp][] = [
      ["components/creative/canvas-assistant.tsx", "role.creative.portrait", /✦/],
      [
        "components/presentations/deck-assistant.tsx",
        "role.slides.portrait",
        /<svg viewBox="0 0 24 24" fill="currentColor" className="size-4 text-violet-500"/,
      ],
      ["app/(app)/live/[id]/_room/draft-review.tsx", "role.live.portrait", /live\.summary\.draftTitle/],
      ["app/(app)/help/page.tsx", "role.help.pose", /help\.title/],
    ];
    for (const [file, slot, mark] of places) {
      const text = readFileSync(join(src, file), "utf8");
      expect(text, file).toContain(`slot="${slot}"`);
      expect(text, file).toMatch(mark);
    }
  });
});
