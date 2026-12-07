// Screenshots from inside a live session (public/help/trainer-live-*.jpg): the trainer, Mia and Tom
// join a session of the demo data with Chrome's test camera and microphone, and the trainer's view is
// taken with the panels the handbook explains (sharing, people, breakout rooms, transcript).
//
//   node apps/web/scripts/help-screenshots-live.mjs
//
// Same needs as help-screenshots.mjs (API_URL, WEB_URL, CHROME_PATH, ONLY). It starts a session of
// its own and ends it afterwards, so the session shows among the past ones from then on.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const API = process.env.API_URL ?? "http://localhost:4000";
const WEB = process.env.WEB_URL ?? "http://localhost:3000";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "help");
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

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
const login = (email) => api("POST", "/v1/auth/dev-login", null, { tenantSlug: "demo", email });

async function enter(browser, session, id) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "en-GB",
    colorScheme: "light",
    permissions: ["camera", "microphone"],
  });
  await context.addInitScript((s) => {
    localStorage.setItem("academy.session", s);
    localStorage.setItem("academy.locale", "en");
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent =
        "nextjs-portal, [data-testid=two-factor-banner], [data-testid=passkey-offer] { display: none !important; }";
      document.head.appendChild(style);
    });
  }, JSON.stringify(session));
  // The shared "screen" is a slide drawn on a canvas, not Chrome's green test screen.
  await context.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
      const c = canvas.getContext("2d");
      const draw = () => {
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, 1280, 720);
        c.fillStyle = "#14b8a6";
        c.fillRect(0, 0, 1280, 14);
        c.fillStyle = "#1e3a5f";
        c.font = "bold 60px sans-serif";
        c.fillText("The recovery position", 90, 160);
        c.font = "36px sans-serif";
        c.fillStyle = "#334155";
        [
          "Kneel beside them, bend the near arm upwards",
          "Lay the far arm across the chest",
          "Bend the far leg and pull it towards you",
          "Tilt the head back, open the mouth slightly",
        ].forEach((line, i) => c.fillText(`${i + 1}.  ${line}`, 110, 280 + i * 80));
      };
      draw();
      setInterval(draw, 500);
      return canvas.captureStream(5);
    };
  });
  await api("PUT", "/v1/me/onboarding", session.token, { done: true });
  // The sensitive-data notice (ADR 0349) asks each person once; confirmed ahead, it doesn't cover the room.
  await api("POST", "/v1/me/sensitive-notice", session.token, {});
  const page = await context.newPage();
  await page.goto(`${WEB}/live/${id}`, { waitUntil: "load", timeout: 180_000 });
  await page.getByRole("button", { name: "Join now" }).click({ timeout: 60_000 });
  await page.waitForTimeout(3000);
  return page;
}

async function shot(page, name) {
  if (ONLY && !ONLY.has(name)) return;
  await page.screenshot({ path: join(OUT, `${name}.jpg`), type: "jpeg", quality: 80 });
  console.log(name);
}

/** A tab of the session's side panel, by its label (a count may stand in front: "3 People"). */
async function panel(page, label) {
  await page
    .getByRole("tab", { name: new RegExp(`${label}$`) })
    .or(page.getByRole("button", { name: new RegExp(`${label}$`) }))
    .first()
    .click();
  await page.waitForTimeout(1000);
}

async function main() {
  const trainer = await login("trainer@demo.test");
  const { courses } = await api("GET", "/v1/courses", trainer.token);
  const firstAid = courses.find((c) => c.title === "First aid at work");
  const { session } = await api("POST", "/v1/live-sessions", trainer.token, {
    title: "First aid practice round",
    description: "Practising the recovery position together.",
    scheduledStart: new Date(Date.now() + 60_000).toISOString(),
    courseId: firstAid.id,
  });
  await api("POST", `/v1/live-sessions/${session.id}/start`, trainer.token);

  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      "--lang=en-GB",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--auto-select-desktop-capture-source=Entire screen",
      "--auto-accept-this-tab-capture",
      // A calm picture for the cameras instead of Chrome's moving test pattern (a .y4m file).
      ...(process.env.FAKE_CAMERA ? [`--use-file-for-fake-video-capture=${process.env.FAKE_CAMERA}`] : []),
    ],
  });
  try {
    const host = await enter(browser, trainer, session.id);
    for (const email of ["learner@demo.test", "tom@demo.test"]) await enter(browser, await login(email), session.id);
    await host.waitForTimeout(4000);

    const warn = (what) => (e) => console.warn(`${what}: ${e.message.split("\n")[0]}`);
    await shot(host, "trainer-live-room");
    await panel(host, "Rooms");
    await shot(host, "trainer-live-breakouts");
    await panel(host, "People");
    await host.locator('summary[aria-label^="Actions for Mia"]').first().click().catch(warn("actions"));
    await host.waitForTimeout(800);
    await shot(host, "trainer-live-moderate");
    await host.locator('summary[aria-label^="Actions for Mia"]').first().click().catch(warn("close actions"));
    // The transcript shows only once an AI provider does speech recognition (Manage → Integrations → AI).
    if (await host.getByRole("tab", { name: /Transcript$/ }).count()) {
      await panel(host, "Transcript");
      await shot(host, "trainer-live-captions");
    } else console.warn("trainer-live-captions: no speech recognition set up, so no transcript tab");
    await host.getByRole("button", { name: "Share a screen, window or tab" }).first().click().catch(warn("share"));
    await host.waitForTimeout(4000);
    await shot(host, "trainer-live-present");
  } finally {
    await browser.close();
    await api("POST", `/v1/live-sessions/${session.id}/end`, trainer.token).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
