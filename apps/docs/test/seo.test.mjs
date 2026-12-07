// robots.txt, the sitemap's filter and llms.txt of the docs site (src/seo.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { inSitemap, llmsTxt, robotsTxt, summaryOf, withDescription } from "../src/seo.mjs";

test("a page without a description gets its first paragraph of prose, within 160 characters", () => {
  const page = [
    "**Where:** the **Companion** tab at the edge of the window.",
    "![Asking the AI learning companion](/help/learner-ai.jpg)",
    ":::tip\nAn aside first.\n:::",
    "The AI learning companion answers questions about your [courses](/en/learn/courses/), any time. Its answers are based on the course material and link to where the topic is covered. AI can be wrong.",
    "## How to",
  ].join("\n\n");
  assert.equal(
    summaryOf(page),
    "The AI learning companion answers questions about your courses, any time. Its answers are based on the course material and link to where the topic is covered.",
  );
  assert.equal(summaryOf("Short and plain."), "Short and plain.");
  assert.equal(summaryOf("# Only a heading\n\n- and a list"), undefined);
  assert.equal(summaryOf(undefined), undefined);
  const long = summaryOf(`${"word ".repeat(60)}end`);
  assert.ok(long.length <= 162 && long.endsWith(" …"));
});

test("the description replaces Starlight's, as meta description and og:description", () => {
  const head = [
    { tag: "title", content: "x" },
    { tag: "meta", attrs: { name: "description", content: "site-wide" } },
    { tag: "meta", attrs: { property: "og:description", content: "site-wide" } },
  ];
  assert.deepEqual(withDescription(head, "Mine."), [
    { tag: "title", content: "x" },
    { tag: "meta", attrs: { name: "description", content: "Mine." } },
    { tag: "meta", attrs: { property: "og:description", content: "Mine." } },
  ]);
});

const site = new URL("https://docs.academy.example/");

test("robots.txt lets every crawler read everything and names the sitemap when the address is known", () => {
  assert.equal(robotsTxt(site), "User-agent: *\nAllow: /\n\nSitemap: https://docs.academy.example/sitemap-index.xml\n");
  assert.equal(robotsTxt(undefined), "User-agent: *\nAllow: /\n");
});

test("the sitemap leaves out the forwarding pages of the old German addresses", () => {
  assert.equal(inSitemap("https://docs.academy.example/en/learn/"), true);
  assert.equal(inSitemap("https://docs.academy.example/de/learn/"), false);
  assert.equal(inSitemap("https://docs.academy.example/develop/"), true);
});

test("llms.txt has one H1, a summary and a list of absolute links per handbook", () => {
  const text = llmsTxt({
    site,
    home: { title: "Handbooks", description: "Guides for everyone\nwho uses Academy." },
    handbooks: [
      {
        id: "learn",
        label: "Learn",
        start: { title: "Learn", description: "For learners." },
        pages: [
          { id: "en/learn/start", title: "First steps", description: "Sign in and find your way." },
          { id: "en/learn/courses", title: "Courses" },
        ],
      },
      { id: "teach", label: "Teach", start: undefined, pages: [] },
    ],
  });
  const lines = text.split("\n");
  assert.equal(lines[0], "# Handbooks");
  assert.equal(lines.filter((l) => l.startsWith("# ")).length, 1);
  assert.equal(lines[2], "> Guides for everyone who uses Academy.");
  assert.ok(text.includes("## Learn\n\nFor learners.\n"));
  assert.ok(text.includes("- [First steps](https://docs.academy.example/en/learn/start/): Sign in and find your way."));
  assert.ok(text.includes("- [Courses](https://docs.academy.example/en/learn/courses/)\n"));
  assert.ok(text.includes("## Teach\n\n- [Teach](https://docs.academy.example/en/teach/): start page"));
  for (const [, url] of text.matchAll(/\]\(([^)]+)\)/g)) assert.match(url, /^https:\/\//);
});
