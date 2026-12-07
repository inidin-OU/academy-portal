// Screenshots for the help pages (public/help/*.jpg), taken from a local Academy with the demo
// data (apps/api/scripts/demo-seed.mjs) and the interface in English, as the handbooks are (ADR 0274).
//
//   node apps/web/scripts/help-screenshots.mjs [textDir]
//
// Needs the API on :4000 and the web app on :3000 (API_URL, WEB_URL), and Chrome (or CHROME_PATH).
// With textDir, each page's visible text is saved next to it, for writing the help texts.
// The pages of a learner with their own platform account (My learning, Pro, purchases …) need that
// account: DEMO_ACCOUNT_EMAIL and DEMO_ACCOUNT_PASSWORD (sign up at /signup, confirm with the link
// the API prints to its log); without them those pictures are left out. ONLY=name,name takes only those.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const API = process.env.API_URL ?? "http://localhost:4000";
const WEB = process.env.WEB_URL ?? "http://localhost:3000";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "help");
const TEXT = process.argv[2] ?? null;
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

async function api(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}
const ACCOUNT = process.env.DEMO_ACCOUNT_EMAIL ?? null;
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const login = (email) =>
  email === ACCOUNT
    ? api("POST", "/v1/auth/login", null, { email, password: process.env.DEMO_ACCOUNT_PASSWORD })
    : api("POST", "/v1/auth/dev-login", null, { tenantSlug: "demo", email });

/** Long pages, taken whole rather than the first screen. */
const FULL = new Set([
  "trainer-lesson-new",
  "trainer-lesson-edit",
  "trainer-course-settings",
  "trainer-live",
  "admin-sales",
  "admin-integrations",
  "admin-security",
  "account-profile",
  "account-assistants",
  "learner-course",
  "admin-chat",
  "admin-ai",
  "admin-developers",
  "admin-hr",
  "admin-organisation",
]);

/**
 * Pictures of a learner to whom the organisation doesn't offer the AI learning companion: the page is
 * told so (its features with aiCompanion off) only in this script, nothing changes in the data.
 */
const NO_COMPANION = new Set(["welcome-learner-no-companion"]);

/**
 * Each picture asks for its own features (a step skipped on an error must not leave them changed for the next);
 * those of NO_COMPANION are told the companion is off.
 */
async function tellFeatures(page, name) {
  const features = "**/v1/me/features";
  await page.unroute(features);
  if (!NO_COMPANION.has(name)) return;
  await page.route(features, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), aiCompanion: false } });
  });
}

/** Addresses a page shows to copy (webhook, redirect URI) as an installation would have them. */
const installationAddresses = (page) =>
  page.evaluate(
    (pairs) => {
      const swap = (text) => pairs.reduce((t, [from, to]) => t.replaceAll(from, to), text);
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) n.nodeValue = swap(n.nodeValue);
      for (const input of document.querySelectorAll("input, textarea")) input.value = swap(input.value);
    },
    [
      [API, "https://api.academy.example.com"],
      [new URL(API).host, "api.academy.example.com"],
      [WEB, "https://academy.example.com"],
      [new URL(WEB).host, "academy.example.com"],
    ],
  );

/** Scrolls a heading to the top of the picture. */
const scrollTo = (name) => async (page) => {
  await page
    .getByRole("heading", { name })
    .first()
    .evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90));
  await page.waitForTimeout(500);
};

/** The skills for the person's own assistant (ADR 0502), with the install steps opened. */
const skills = async (page) => {
  await page.getByText("How to install", { exact: true }).first().click();
  await page.waitForTimeout(600);
  await scrollTo("Skills for your assistant")(page);
};

/** Picks a tab of a page or side panel by its label. */
const tab = (name) => async (page) => {
  const asTab = page.getByRole("tab", { name, exact: true });
  await ((await asTab.count()) ? asTab : page.getByRole("button", { name, exact: true })).first().click();
  await page.waitForTimeout(800);
};
/** Opens the first entry of a list by a text it shows. */
const open = (text) => async (page) => {
  await page.getByText(text).first().click();
  await page.waitForTimeout(1200);
};

/** Clicks a button (or another role) by its name. */
const click =
  (name, opts = {}) =>
  async (page) => {
    await page
      .getByRole(opts.role ?? "button", { name, exact: opts.exact ?? false })
      .nth(opts.nth ?? 0)
      .click();
    await page.waitForTimeout(800);
  };
/** Opens the learning companion at the window's edge, then one of its areas. */
const companion = (area) => async (page) => {
  await page.getByRole("button", { name: "Open the learning companion" }).click();
  await page.waitForTimeout(800);
  if (area) {
    await page.locator(`[data-testid=companion-tab-${area}]`).click();
    await page.waitForTimeout(800);
  }
};

/** Pages per person: [file name, path, optional action before the picture]. */
function shots(ids) {
  return {
    "learner@demo.test": learnerShots(ids),
    "tom@demo.test": [
      [
        "learner-certificate",
        "/home",
        async (page) => {
          await page.goto(
            `${WEB}${await page.getByRole("link", { name: "Certificate", exact: true }).first().getAttribute("href")}`,
            { waitUntil: "load" },
          );
          await page.waitForTimeout(2500);
        },
      ],
    ],
    ...(ACCOUNT
      ? {
          [ACCOUNT]: [
            ["account-learning", "/learning"],
            ["account-pro", "/premium"],
            ["account-planner", "/planner"],
            ["account-flashcards", "/flashcards"],
            ["account-documents", "/my-documents"],
            ["account-purchases", "/purchases"],
          ],
        }
      : {}),
    "trainer@demo.test": trainerShots(ids),
    "owner@demo.test": ownerShots(),
    "admin@demo.test": [
      ["admin-my-team", "/my-team"],
      ["admin-agent-skills", "/account#assistants", skills],
    ],
  };
}

/** The learner's pages: welcome steps, learning, account, companion and creative space. */
function learnerShots({ course, reading, quiz, room, fireSafety }) {
  return [
    ["welcome-learner-1", "/home", "welcome"],
    ["welcome-learner-2", "/home", "welcome:1"],
    ["welcome-learner-3", "/home", "welcome:2"],
    ["welcome-learner-4", "/home", "welcome:3"],
    ["welcome-learner-no-companion", "/home", "welcome"],
    ["learner-home", "/home"],
    ["learner-course", `/courses/${course}`],
    ["learner-lesson", `/learn/${course}/${reading}`],
    ["learner-quiz", `/learn/${course}/${quiz}`],
    ["learner-mentor-panel", `/learn/${course}/${reading}`, click("AI assistant")],
    ["learner-live", "/live"],
    ["learner-ai", "/home", click("Companion")],
    ["learner-mentoring", "/mentoring"],
    ["learner-groups", "/hubs"],
    ["learner-search", "/search?q=emergency"],
    ["account-menu", "/home", click("My account")],
    ["account-profile", "/account#profile"],
    ["account-security", "/account#security"],
    ["account-assistants", "/account#assistants"],
    ["account-agent-skills", "/account#assistants", skills],
    ["account-data", "/account#data"],
    ["learner-companion-plan", "/home", companion("plan")],
    ["learner-companion-languages", "/home", companion("languages")],
    ["learner-companion-memory", "/mentor/memory"],
    ["learner-creative", "/creative"],
    ["learner-creative-room", `/creative/${room}`],
    ["learner-exchange", "/community"],
    ["learner-notes", `/learn/${course}/${reading}`, tab("Notes")],
    ["learner-ask", `/learn/${course}/${reading}`, tab("Ask")],
    ["learner-inbox", "/inbox", open("Practising CPR together?")],
    // The rating is a one-line card now; the picture shows its window.
    ["learner-rating", `/courses/${fireSafety}`, click("Rate the course")],
    ["learner-my-courses", "/my-courses"],
    ["learner-my-classes", "/my-classes"],
    ["learner-downloads", "/downloads"],
    ["learner-lab", "/lab"],
    ["learner-tickets", "/help/tickets"],
  ];
}

/** The trainer's pages: authoring, studio, classes, insights and teaching tools. */
function trainerShots({ course, cls, learner, room, fireSafety }) {
  return [
    ["welcome-trainer-2", "/home", "welcome:1"],
    ["trainer-courses", "/author"],
    ["trainer-course-overview", `/author/${course}`],
    ["trainer-course-content", `/author/${course}#content`],
    ["trainer-lesson-new", `/author/${course}#content`, click("Add item")],
    ["trainer-lesson-edit", `/author/${course}#content`, click("Edit")],
    ["trainer-course-settings", `/author/${course}#settings`],
    ["trainer-studio-recordings", "/studio#recordings"],
    ["trainer-studio-presentations", "/presentations"],
    ["trainer-studio-avatars", "/studio#avatars"],
    ["trainer-studio-translate", "/translate"],
    ["trainer-classes", "/classes"],
    ["trainer-insights", "/analytics"],
    ["trainer-live", "/live"],
    ["trainer-course-studio", "/course-studio"],
    ["trainer-material-kits", "/material-kits"],
    ["trainer-coding-tasks", `/classes/${cls}#lab`],
    ["trainer-learner-profile", `/students/${learner}`],
    ["trainer-course-insights", `/analytics/${course}`],
    ["trainer-evaluations", "/evaluations"],
    ["trainer-creative", "/creative"],
    ["trainer-creative-room", `/creative/${room}`],
    ["trainer-inbox", "/inbox", open("The emergency call")],
    ["trainer-live-followup", "/live#questions"],
    ["trainer-ratings", `/analytics/${fireSafety}#ratings`],
    ["trainer-diagrams", "/diagrams"],
    ["trainer-whiteboard", "/whiteboard"],
    ["trainer-mentoring", "/mentoring", tab("Offer my time")],
    ["trainer-video-editor", "/studio#edit"],
    ["trainer-ai-video-upload", "/studio#recordings"],
    ["trainer-agent-skills", "/account#assistants", skills],
  ];
}

/** The organisation owner's pages: administration, sign-in, integrations, sales and tickets. */
function ownerShots() {
  return [
    ["welcome-owner-1", "/home", "welcome"],
    ["welcome-owner-2", "/home", "welcome:1"],
    ["welcome-owner-3", "/home", "welcome:2"],
    ["admin-people", "/admin/people"],
    ["admin-invite", "/admin/people", click("Add person")],
    ["admin-organisation", "/admin/organisation"],
    ["admin-organisation-page", "/admin/organisation#profile/page"],
    ["admin-sales", "/admin/sales"],
    ["admin-integrations", "/admin/integrations"],
    ["admin-security", "/admin/security"],
    ["admin-sign-in", "/admin/sign-in"],
    ["admin-chat", "/admin/integrations#chat"],
    // A connection is a folded line: opened, then scrolled to the top of the picture.
    [
      "admin-sign-in-domain",
      "/admin/sign-in",
      async (page) => {
        const line = page.locator("details > summary", { hasText: "Company account" }).first();
        if (!(await line.evaluate((el) => el.parentElement.open))) await line.click();
        await page.waitForTimeout(600);
        await line.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90));
        await page.waitForTimeout(500);
      },
    ],
    // Connecting a sign-in happens in a window; SCIM is the page's second tab.
    [
      "admin-sign-in-saml",
      "/admin/sign-in",
      async (page) => {
        await click("Connect a sign-in")(page);
        await page.getByRole("dialog").getByLabel("Provider").selectOption({ label: "SAML 2.0" });
        await page.waitForTimeout(500);
      },
    ],
    ["admin-scim", "/admin/sign-in", tab("Automatic provisioning (SCIM)")],
    ["admin-ai", "/admin/integrations#ai"],
    [
      "admin-hr",
      "/admin/integrations#hr",
      async (page) => {
        await page.getByRole("button", { name: "Connect HR system" }).first().click();
        await page.waitForTimeout(800);
      },
    ],
    ["admin-developers", "/admin/integrations#developers"],
    [
      "admin-webhook-deliveries",
      "/admin/integrations#developers/webhooks",
      async (page) => {
        await page.getByRole("button", { name: "Deliveries" }).first().click();
        await page.waitForTimeout(1500);
      },
    ],
    ["admin-teams", "/admin/teams"],
    ["admin-rules", "/admin/teams#rules"],
    ["admin-compliance", "/compliance"],
    ["admin-skills", "/people/skills"],
    ["admin-evidence", "/people/evidence"],
    ["admin-reports", "/admin/reports"],
    ["admin-learners", "/admin/learners"],
    ["admin-insights", "/admin/analytics"],
    ["admin-retention", "/admin/retention"],
    ["admin-knowledge", "/admin/knowledge"],
    ["admin-materials", "/admin/materials"],
    ["admin-plan", "/admin/plan"],
    ["admin-payments", "/admin/sales#payments"],
    ["admin-offers", "/admin/sales#offers"],
    ["admin-vouchers", "/admin/sales#vouchers"],
    ["admin-mentoring", "/admin/mentoring"],
    ["admin-contracts", "/admin/organisation#contracts"],
    // Shows only with an HR system that takes evidence connected (Personio, Factorial, HiBob, Odoo,
    // Frappe), which the demo data can't do: taken by hand with a connection put into the database.
    ...(process.env.HR_EVIDENCE
      ? [["admin-hr-evidence", "/admin/integrations#hr", scrollTo("Evidence back to the HR system")]]
      : []),
    ["admin-tickets", "/admin/tickets"],
    [
      "admin-ticket",
      "/admin/tickets",
      async (page) => {
        await page.getByText("Quiz result not shown").first().click();
        await page.waitForURL(/\/admin\/tickets\/./, { timeout: 120_000 });
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(1500);
      },
    ],
  ];
}

async function main() {
  await mkdir(OUT, { recursive: true });
  if (TEXT) await mkdir(TEXT, { recursive: true });
  const ids = await demoIds();

  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--lang=en-GB"] });
  try {
    for (const [email, all] of Object.entries(shots(ids))) {
      const list = all.filter(([name]) => !ONLY || ONLY.has(name));
      if (!list.length) continue;
      await shootPerson(browser, email, list);
    }
  } finally {
    await browser.close();
  }
}

/** The ids of the demo data the page addresses need: a course, its lessons, a class, a learner and a room. */
async function demoIds() {
  const trainer = await login("trainer@demo.test");
  const { courses } = await api("GET", "/v1/courses", trainer.token);
  const firstAid = courses.find((c) => c.title === "First aid at work");
  const { course } = await api("GET", `/v1/courses/${firstAid.id}`, trainer.token);
  const items = course.modules.flatMap((m) => m.learningObjects);
  const { classes } = await api("GET", "/v1/classes", trainer.token);
  const learner = await login("learner@demo.test");
  return {
    course: course.id,
    reading: items.find((i) => i.type === "reading").id,
    quiz: items.find((i) => i.type === "quiz").id,
    cls: classes[0].id,
    learner: learner.user.id,
    room: (await api("GET", "/v1/creative/spaces?scope=organisation", trainer.token)).spaces[0]?.id,
    fireSafety: courses.find((c) => c.title === "Fire safety warden").id,
  };
}

/** One person's pictures, signed in as them in a browser context of their own. */
async function shootPerson(browser, email, list) {
  const session = await login(email);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "en-GB",
    colorScheme: "light",
  });
  await context.addInitScript((s) => {
    localStorage.setItem("academy.session", s);
    localStorage.setItem("academy.locale", "en");
    // No Next.js development badge in the pictures, nor the notices that come and go (the second
    // sign-in step's deadline, the passkey offer): they aren't part of the page a guide explains.
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent =
        "nextjs-portal, [data-testid=two-factor-banner], [data-testid=passkey-offer] { display: none !important; }";
      document.head.appendChild(style);
    });
  }, JSON.stringify(session));
  const page = await context.newPage();
  for (const shot of list) await shootPage(page, { email, session }, shot);
  if (email !== ACCOUNT) await api("PUT", "/v1/me/onboarding", session.token, { done: true });
  await context.close();
}

/** One picture: the page opened and settled, the welcome steps or the action done, then taken (and its text). */
async function shootPage(page, { email, session }, [name, path, action]) {
  const welcome = typeof action === "string" ? Number(action.split(":")[1] ?? 0) : null;
  // The welcome wizard shows only for people who haven't been through it.
  // A learner with only a platform account has no organisation's welcome to go through.
  if (email !== ACCOUNT)
    await api("PUT", "/v1/me/onboarding", session.token, {
      done: welcome === null,
      goal:
        welcome === null
          ? null
          : name.includes("owner")
            ? "invite"
            : name.includes("trainer")
              ? "create-course"
              : "start-course",
    });
  await tellFeatures(page, name);
  await openSettled(page, name, path);
  // The sensitive-data notice (ADR 0349) asks once per person: confirmed as a person would, so it
  // doesn't cover the page it is not about (a platform account has no welcome window that asks it).
  const notice = page.getByRole("dialog", { name: "Before you go on" });
  if (welcome === null && (await notice.count())) {
    await notice.getByRole("checkbox").check();
    await notice.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(800);
  }
  // The welcome window (not the development server's own notices, which also call themselves dialogs).
  const wizard = page.locator("[role=dialog][aria-labelledby=welcome-title]");
  if (welcome !== null) {
    try {
      await throughWelcome(page, wizard, welcome);
    } catch (err) {
      console.warn(`${name}: ${err.message.split("\n")[0]}`);
      return;
    }
  } else if (typeof action === "function") {
    await action(page).catch((err) => console.warn(`${name}: ${err.message.split("\n")[0]}`));
  }
  await installationAddresses(page);
  await page.screenshot({ path: join(OUT, `${name}.jpg`), type: "jpeg", quality: 80, fullPage: FULL.has(name) });
  if (TEXT) {
    const text = await (welcome !== null ? wizard : page.locator("body")).innerText();
    await writeFile(join(TEXT, `${name}.txt`), text, "utf8");
  }
  console.log(name);
}

/** Opens a page fresh and waits until its content has loaded. */
async function openSettled(page, name, path) {
  // Live pages keep a connection open, so the network never goes quiet: wait for the page, then a moment.
  // A fresh page each time: going to the same address with another #tab would keep forms open.
  await page.goto("about:blank");
  // The development server compiles a page on its first visit, which can take longer than a
  // visit should: one more try then.
  await page
    .goto(`${WEB}${path}`, { waitUntil: "load", timeout: 120_000 })
    .catch(() => page.goto(`${WEB}${path}`, { waitUntil: "load", timeout: 180_000 }));
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
  // Pages fetch their content after loading: wait until the main part has more than the frame and
  // no "Loading…" any more (the development server can take a while on a page's first visit).
  await page
    .waitForFunction(
      () => {
        const main = document.querySelector("main");
        return !!main && main.innerText.trim().length > 80 && !document.body.innerText.includes("Loading…");
      },
      null,
      { timeout: 30_000, polling: 500 },
    )
    .catch(() => console.warn(`${name}: still loading after 30 s`));
  await page.waitForTimeout(1200);
}

/** Goes `welcome` steps into the welcome window; throws when the window does not come. */
async function throughWelcome(page, wizard, welcome) {
  // The sensitive-data notice (ADR 0349) is passed without a picture: ticked, then on; the
  // numbered pictures stay the hello, goal, about and tour steps.
  const next = async () => {
    await wizard.getByRole("button").last().click();
    await page.waitForTimeout(400);
  };
  const passNotice = async () => {
    if (!(await wizard.getByRole("heading", { name: "Before you start" }).count())) return;
    const box = wizard.getByRole("checkbox");
    if ((await box.count()) && !(await box.first().isChecked())) await box.first().check();
    await next();
  };
  await wizard.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  for (let i = 0; i < welcome; i++) {
    await passNotice();
    await next();
  }
  await passNotice();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
