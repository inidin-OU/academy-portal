import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { Markdown, markdownUrl } from "./markdown";

/** Lesson texts and other written text: no active content gets through (ADR 0008, 0556). */
const render = (markdown: string, mascot = true) =>
  renderToStaticMarkup(
    <I18nProvider>
      <Markdown mascot={mascot}>{markdown}</Markdown>
    </I18nProvider>,
  );

/** Every tag of the output with its attributes. */
const tags = (html: string) =>
  [...html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)].map((m) => ({ name: m[1]!.toLowerCase(), attrs: m[2]! }));

/**
 * No script, frame, object, form, handler or dangerous address in any tag. A code block's bar is the app's own (its
 * copy button, ADR 0592): only its language's name comes from the text, as words.
 */
function expectInert(html: string) {
  for (const { name, attrs } of tags(html.replace(/<figcaption\b[\s\S]*?<\/figcaption>/g, ""))) {
    expect(
      [
        "script",
        "iframe",
        "object",
        "embed",
        "svg",
        "math",
        "style",
        "form",
        "input",
        "button",
        "base",
        "meta",
        "link",
      ],
      html,
    ).not.toContain(name);
    expect(attrs, html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(attrs, html).not.toMatch(
      /\s(href|src|srcset|action|formaction|xlink:href)\s*=\s*"\s*(javascript|vbscript|data|file):/i,
    );
    expect(attrs, html).not.toMatch(/\sstyle\s*=/i);
    // The parser's own node never becomes an attribute ("[object Object]").
    expect(attrs, html).not.toMatch(/\snode\s*=/i);
  }
}

describe("addresses in written text (ADR 0556)", () => {
  it("keeps web and mail links, our own paths, anchors and queries", () => {
    for (const ok of [
      "https://example.org/a?b=1#c",
      "HTTP://example.org",
      "mailto:someone@example.org",
      "/courses/1",
      "#part-2",
      "?tab=2",
      "notes/page",
    ]) {
      expect(markdownUrl(ok, "href"), ok).toBe(ok);
    }
    expect(markdownUrl("/v1/lesson-pictures/o/c/p.png", "src")).toBe("/v1/lesson-pictures/o/c/p.png");
  });
  it("drops every other scheme, in any case or spelling, and addresses of other sites without a scheme", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      " javascript:alert(1)",
      "java\tscript:alert(1)",
      "\u0001javascript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
      "DATA:image/svg+xml,<svg onload=alert(1)>",
      "file:///etc/passwd",
      "ftp://example.org",
      "//evil.example/x",
      "/\\evil.example/x",
      "\\\\evil.example\\x",
    ]) {
      expect(markdownUrl(bad, "href"), bad).toBe("");
    }
    expect(markdownUrl("mailto:someone@example.org", "src")).toBe("");
    expect(markdownUrl("data:image/png;base64,AAAA", "src")).toBe("");
  });
});

describe("rendering written text without active content (ADR 0556)", () => {
  it("drops dangerous link addresses, also from entities, references and autolinks, and keeps the words", () => {
    for (const text of [
      "[click](javascript:alert(1))",
      "[click](JAVASCRIPT:alert(1))",
      "[click](java&#x73;cript:alert(1))",
      "[click](&#106;avascript:alert(1))",
      "[click](javascript&colon;alert(1))",
      "[click](&#x6A;&#x61;&#x76;&#x61;&#x73;&#x63;&#x72;&#x69;&#x70;&#x74;&#x3A;alert(1))",
      "[click](vbscript:msgbox(1))",
      "[click](data:text/html;base64,PHNjcmlwdD4=)",
      "[click][r]\n\n[r]: javascript:alert(1)",
      "<javascript:alert(1)>",
      "[click](//evil.example)",
    ]) {
      const html = render(text);
      expectInert(html);
      expect(html.toLowerCase(), text).not.toMatch(/href="[^"]*(javascript|vbscript|data):/);
      expect(html, text).not.toContain('href="//');
    }
    expect(render("[click](javascript:alert(1))")).toContain("click");
  });

  it("shows raw HTML as text, never as tags", () => {
    for (const text of [
      "<script>alert(1)</script>",
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(1)">x</a>',
      '<iframe src="https://evil.example"></iframe>',
      "<svg onload=alert(1)>",
      '<div style="position:fixed">x</div>',
      "Text <b onmouseover=alert(1)>x</b>",
      "<details open ontoggle=alert(1)>",
    ]) {
      const html = render(text);
      expectInert(html);
      // The words are still there, escaped.
      expect(html, text).toContain("&lt;");
    }
  });

  it("does not load pictures with dangerous or outside addresses", () => {
    for (const text of [
      "![x](javascript:alert(1))",
      "![x](data:image/svg+xml;base64,PHN2Zy8+)",
      "![x](https://tracker.example/p.gif)",
      // A lesson picture's path on another host, or one that leaves the pictures (ADR 0562).
      "![x](https://tracker.example/v1/lesson-pictures/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/AAAAAAAAAAAAAAAA.jpg)",
      "![x](/v1/lesson-pictures/../../v1/me)",
    ]) {
      const html = render(text);
      expectInert(html);
      expect(html, text).not.toContain("<img");
    }
  });

  it("opens outside links in a new tab without opener or referrer, and keeps mail and own links", () => {
    const html = render("[docs](https://example.org/docs) [mail](mailto:a@example.org) [course](/courses/1)");
    expect(html).toMatch(/<a [^>]*href="https:\/\/example\.org\/docs"[^>]*rel="noopener noreferrer"/);
    expect(html).toMatch(/target="_blank"/);
    expect(html).toContain('href="mailto:a@example.org"');
    expect(html).toContain('href="/courses/1"');
  });

  it("shows the formatting the editor writes", () => {
    const html = render(
      "## Title\n\n**b1** *i1* `c1`\n\n- a\n- b\n\n1. one\n\n> quote\n\n```\nx = 1\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |",
    );
    for (const tag of [
      "<h3",
      "<strong>b1</strong>",
      "<em>i1</em>",
      "<code",
      "<ul",
      "<ol",
      "<blockquote",
      "<pre",
      "<table",
      "<th",
    ]) {
      expect(html).toContain(tag);
    }
    expectInert(html);
  });

  it("boxes callouts and names a code block's language (ADR 0592)", () => {
    const html = render("> [!TIP]\n> Four words.\n\n```python\nx = 1\n```\n\n> plain quote");
    expect(html).toContain("<aside");
    expect(html).not.toContain("[!TIP]");
    expect(html).toContain("Python");
    expect(html).toContain("<blockquote");
    expectInert(html);
    // Posts and legal texts know neither.
    expect(render("> [!TIP]\n> Four words.", false)).toContain("[!TIP]");
  });
});
