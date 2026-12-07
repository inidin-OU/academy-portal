// Against a running local Academy, e.g. WEB_URL=http://localhost:3000 node scripts/marketing-layout.mjs.
// CHROME_PATH can select an installed Chromium. No account, API writes or mail are needed.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const base = process.env.WEB_URL || "http://localhost:3000";
const chrome =
  process.env.CHROME_PATH ||
  ["/usr/bin/chromium", "/usr/bin/google-chrome", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(
    existsSync,
  );
const browser = await chromium.launch({ executablePath: chrome, headless: true });
const widths = [320, 390, 768, 960, 961, 1280, 1440];
const paths = ["/", "/features", "/use-cases", "/pricing", "/beta-access"];
const page = await browser.newPage({ locale: "en-GB" });
page.setDefaultNavigationTimeout(150000);
let count = 0;

function geometry() {
  const errors = [];
  const root = document.querySelector("main").parentElement.closest("[lang]");
  const visible = (el) => el?.getBoundingClientRect().width > 0 && el?.getBoundingClientRect().height > 0;
  const describe = (el) => el.textContent.trim().slice(0, 50);
  if (document.documentElement.scrollWidth > innerWidth + 1) errors.push("page wider than viewport");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode,
      el = node.parentElement;
    if (
      !node.textContent.trim() ||
      !visible(el) ||
      el.closest(
        "svg, script, style, option, noscript, .skip-link, [aria-hidden=true], dialog:not([open]), [hidden], details:not([open]) > :not(summary)",
      )
    )
      continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (!rect.width || !rect.height) continue;
      if (rect.left < -1 || rect.right > document.documentElement.clientWidth + 1)
        errors.push("offscreen: " + describe(el));
      for (let p = el; p && p !== root; p = p.parentElement) {
        const style = getComputedStyle(p),
          box = p.getBoundingClientRect();
        if (
          (/hidden|clip/.test(style.overflowX) && (rect.left < box.left - 1 || rect.right > box.right + 1)) ||
          (/hidden|clip/.test(style.overflowY) && (rect.top < box.top - 2 || rect.bottom > box.bottom + 2))
        ) {
          errors.push("clipped: " + describe(el));
          break;
        }
      }
    }
  }
  function siblings(selector) {
    for (const parent of root.querySelectorAll(selector)) {
      const children = Array.from(parent.children).filter(
        (el) => visible(el) && !el.matches("svg, [aria-hidden=true]") && el.textContent.trim() !== "✧",
      );
      for (const [i, a] of children.entries())
        for (const b of children.slice(i + 1)) {
          const x = a.getBoundingClientRect(),
            y = b.getBoundingClientRect();
          if (
            Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 &&
            Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1
          )
            errors.push("overlap in " + selector + ": " + describe(a) + " / " + describe(b));
        }
    }
  }
  for (const selector of [
    ".header-inner",
    ".desktop-nav",
    ".header-actions",
    ".hero-grid",
    ".hero-copy",
    ".hero-actions",
    ".feature-card",
    ".final-cta",
    ".trust-strip",
    "#platform",
    '[aria-labelledby="features-title"] > [aria-hidden="true"]',
  ])
    siblings(selector);
  return [...new Set(errors)].slice(0, 8);
}

try {
  await page.goto(base);
  const locales = await page.locator(".language option").evaluateAll((options) => options.map((o) => o.value));
  assert(locales.includes("de"), "German must be exercised");
  for (const route of paths) {
    await page.goto(new URL(route, base).href);
    // English SSR precedes hydration and restoration of the last visitor preference.
    await page.waitForFunction(
      () =>
        document.querySelector("main")?.closest("[lang]")?.lang === (localStorage.getItem("academy.locale") || "en"),
    );
    for (const locale of locales) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator(".language select").selectOption(locale);
      await page.locator("main").evaluate(async (main, lang) => {
        for (let i = 0; i < 200 && main.closest("[lang]").lang !== lang; i++)
          await new Promise((r) => setTimeout(r, 50));
        if (main.closest("[lang]").lang !== lang) throw Error("Marketing catalogue did not switch to " + lang);
        await document.fonts.ready;
      }, locale);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        assert.deepEqual(await page.evaluate(geometry), [], [route, locale, width].join(" "));
        count++;
      }
    }
    await page.setViewportSize({ width: 320, height: 800 });
    await page.locator(".menu-toggle").click();
    assert(await page.locator(".mobile-language select").isVisible());
    assert.deepEqual(await page.evaluate(geometry), [], route + " open mobile menu");
    await page.keyboard.press("Escape");
    assert(!(await page.locator(".mobile-nav").isVisible()));
    console.log(route, locales.join(", "), widths.join("/"), "px OK");
  }
  // Simulate a future catalogue with long compounds AND several extra wrapped lines.
  await page.goto(base);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page
      .locator(".hero h1 span, .hero-description, .feature-copy h3, .final-cta h2, .desktop-nav a")
      .evaluateAll((els) =>
        els.forEach((el) => {
          el.textContent =
            "Weiterbildungsorganisationen für grenzüberschreitende Zusammenarbeit und Kompetenzentwicklung";
        }),
      );
    assert.deepEqual(await page.evaluate(geometry), [], "expanded translation at " + width);
  }
  console.log(count + " localized layouts and " + widths.length + " expansion cases passed.");
} finally {
  await browser.close();
}
