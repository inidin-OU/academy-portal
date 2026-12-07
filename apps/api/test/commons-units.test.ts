import { describe, expect, it } from "vitest";
import { htmlToMarkdown, licenseOf, pageMeta } from "../src/commons/extract.js";
import { pageReservesTdm, robotsAllow, robotsRules, tdmrepReserves } from "../src/commons/fetch.js";
import { classify, normaliseUrl, originGroup, trustFor } from "../src/commons/sources.js";

describe("robots.txt", () => {
  const txt = [
    "User-agent: *",
    "Disallow: /private/",
    "Allow: /private/open",
    "",
    "User-agent: GPTBot",
    "Disallow: /",
    "",
    "User-agent: Academy-Knowledge",
    "Disallow: /no-academy",
    "Disallow: /*.json$",
  ].join("\n");

  it("takes the group naming us, else everyone's; the longest rule decides", () => {
    const ours = robotsRules(txt);
    expect(robotsAllow(ours, "/no-academy/page")).toBe(false);
    expect(robotsAllow(ours, "/data.json")).toBe(false);
    expect(robotsAllow(ours, "/data.json?x=1")).toBe(true);
    // Our group says nothing about /private: only our group counts once it exists.
    expect(robotsAllow(ours, "/private/x")).toBe(true);
    const everyone = robotsRules("User-agent: *\nDisallow: /private/\nAllow: /private/open\n");
    expect(robotsAllow(everyone, "/private/x")).toBe(false);
    expect(robotsAllow(everyone, "/private/open/page")).toBe(true);
    expect(robotsAllow(robotsRules(""), "/anything")).toBe(true);
  });

  it("still honours a group for the reader's former name", () => {
    const former = robotsRules(
      ["User-agent: *", "Allow: /", "", "User-agent: Academy-Knowledge", "Disallow: /"].join("\n"),
    );
    expect(robotsAllow(former, "/page")).toBe(false);
  });
});

describe("the TDM reservation", () => {
  it("is read from tdmrep.json, headers and meta tags", () => {
    const rules = [
      { location: "/", "tdm-reservation": 0 },
      { location: "/books/*", "tdm-reservation": 1 },
    ];
    expect(tdmrepReserves(rules, "/books/one")).toBe(true);
    expect(tdmrepReserves(rules, "/articles/one")).toBe(false);
    expect(pageReservesTdm({ "tdm-reservation": "1" }, null)).toBe(true);
    expect(pageReservesTdm({ "x-robots-tag": "noindex, noai" }, null)).toBe(true);
    expect(pageReservesTdm({}, '<meta name="tdm-reservation" content="1">')).toBe(true);
    expect(pageReservesTdm({}, '<meta name="robots" content="index, noai">')).toBe(true);
    expect(pageReservesTdm({}, '<meta name="robots" content="index, follow">')).toBe(false);
  });
});

describe("sources", () => {
  it("are official, expert or general by their site; groups keep a publisher's pages together", () => {
    expect(classify("https://eur-lex.europa.eu/eli/reg/2024/1689/oj", null)).toMatchObject({
      trust: "official",
      license: "official_work",
      keepsText: true,
      originGroup: "eur-lex.europa.eu",
    });
    expect(classify("https://digital-strategy.ec.europa.eu/en/faqs", null)).toMatchObject({
      trust: "official",
      license: "cc_by",
      keepsText: true,
      originGroup: "ec.europa.eu",
    });
    expect(classify("http://publications.europa.eu/resource/cellar/x/DOC_1", null)).toMatchObject({
      trust: "official",
      license: "official_work",
      originGroup: "publications.europa.eu",
    });
    expect(classify("https://www.edpb.europa.eu/x", null)).toMatchObject({ trust: "official", license: "unknown" });
    expect(classify("https://www.bsi.bund.de/DE/Themen/x.html", null)).toMatchObject({
      trust: "official",
      originGroup: "bsi.bund.de",
    });
    expect(classify("https://csrc.nist.gov/pubs/sp/800/145/final", null)).toMatchObject({
      trust: "official",
      license: "public_domain",
      originGroup: "nist.gov",
    });
    expect(classify("https://docs.aws.amazon.com/whitepapers/x", null)).toMatchObject({
      trust: "official",
      originGroup: "amazon.com",
      fields: ["product", "tech"],
    });
    // Each site is official for its fields: a law portal for law, the BSI for security, Wikipedia for nothing in particular.
    expect(classify("https://eur-lex.europa.eu/x", null).fields).toEqual(["law", "tax"]);
    expect(classify("https://www.bsi.bund.de/x", null).fields).toEqual(expect.arrayContaining(["security", "tech"]));
    expect(classify("https://de.wikipedia.org/wiki/X", null).fields).toBeNull();
    expect(trustFor("official", ["law", "tax"], "tech")).toBe("general");
    expect(trustFor("official", ["law", "tax"], "law")).toBe("official");
    expect(trustFor("official", null, "tech")).toBe("official");
    expect(trustFor("low", ["law"], "tech")).toBe("low");
    // All Wikipedias are one source.
    expect(originGroup("https://de.wikipedia.org/wiki/Cloud_Computing")).toBe(
      originGroup("https://en.wikipedia.org/wiki/Cloud_computing"),
    );
    expect(classify("https://de.wikipedia.org/wiki/X", null)).toMatchObject({
      trust: "general",
      license: "cc_by_sa",
      keepsText: true,
    });
    expect(classify("https://blog.example.co.uk/post", null)).toMatchObject({
      trust: "general",
      license: "unknown",
      keepsText: false,
      originGroup: "example.co.uk",
    });
    // The page's own licence wins.
    expect(classify("https://example.com/a", "cc_by")).toMatchObject({ license: "cc_by", keepsText: true });
  });

  it("keep one address per page", () => {
    expect(normaliseUrl("https://Example.com/a/?utm_source=x&id=2#part")).toBe("https://example.com/a?id=2");
  });
});

describe("reading HTML", () => {
  const html = `<!doctype html><html lang="de"><head><title>Cloud &amp; Co</title>
    <meta property="article:published_time" content="2026-03-01T10:00:00Z"><meta property="og:site_name" content="Beispiel">
    <link rel="license" href="https://creativecommons.org/licenses/by/4.0/"></head>
    <body><nav>Menü</nav><main><h1>Cloud</h1><p>Die Cloud ist <b>flexibel</b>.</p><ul><li>IaaS</li><li>PaaS</li></ul>
    <table><tr><th>Modell</th><th>Beispiel</th></tr><tr><td>SaaS</td><td>E-Mail</td></tr></table><script>x()</script></main>
    <footer>© Beispiel</footer></body></html>`;

  it("keeps the main content as Markdown and reads title, date, language and licence", () => {
    const md = htmlToMarkdown(html);
    expect(md).toContain("# Cloud");
    expect(md).toContain("Die Cloud ist flexibel .");
    expect(md).toContain("- IaaS");
    expect(md).toContain("| SaaS | E-Mail |");
    expect(md).not.toContain("Menü");
    expect(md).not.toContain("x()");
    expect(pageMeta(html, "https://example.com/c")).toEqual({
      title: "Cloud & Co",
      publisher: "Beispiel",
      publishedAt: "2026-03-01",
      language: "de",
      license: "cc_by",
    });
    expect(licenseOf('<a rel="license" href="https://creativecommons.org/licenses/by-nc/4.0/">')).toBe("copyrighted");
    expect(licenseOf('<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a>')).toBe("cc0");
    expect(licenseOf("<p>nothing</p>")).toBeNull();
  });
});
