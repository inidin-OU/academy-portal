import { describe, expect, it } from "vitest";
import { defuse, type DefusableElement } from "./defuse";
import { isViewableType, isWebAddress } from "./web-address";

/** A tiny element tree, enough for defuse (no DOM in these tests). */
class Node implements DefusableElement {
  attrs = new Map<string, string>();
  children: Node[] = [];
  parent: Node | null = null;
  constructor(
    readonly localName: string,
    attrs: Record<string, string> = {},
    children: Node[] = [],
  ) {
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
    for (const c of children) this.add(c);
  }
  add(c: Node) {
    c.parent = this;
    this.children.push(c);
  }
  get attributes() {
    return [...this.attrs].map(([name, value]) => ({ name, value }));
  }
  removeAttribute(name: string) {
    this.attrs.delete(name);
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  all(): Node[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  querySelectorAll(selectors: string) {
    if (selectors === "*") return this.all();
    const names = selectors.split(",").map((s) => s.trim().toLowerCase());
    return this.all().filter((n) => names.includes(n.localName.toLowerCase()));
  }
}

describe("defusing a rendered document", () => {
  it("keeps links to web pages and anchors, and drops script addresses", () => {
    const good = new Node("a", { href: "https://example.org/x" });
    const anchor = new Node("a", { href: "#_Toc1" });
    const bad = new Node("a", { href: " javascript:alert(1)" });
    const data = new Node("a", { href: "data:text/html,<script>1</script>" });
    const root = new Node("div", {}, [new Node("p", {}, [good, anchor, bad, data])]);
    defuse(root);
    expect(good.attrs.get("href")).toBe("https://example.org/x");
    expect(good.attrs.get("target")).toBe("_blank");
    expect(good.attrs.get("rel")).toBe("noopener noreferrer");
    expect(anchor.attrs.get("href")).toBe("#_Toc1");
    expect(bad.attrs.has("href")).toBe(false);
    expect(data.attrs.has("href")).toBe(false);
  });

  it("removes scripts, frames and event handlers, and keeps pictures from blob addresses", () => {
    const script = new Node("script");
    const frame = new Node("iframe", { src: "https://example.org" });
    const handler = new Node("span", { onclick: "steal()", class: "run" });
    const svgLink = new Node("a", { "xlink:href": "javascript:steal()" });
    const picture = new Node("img", { src: "blob:https://academy.test/1", onerror: "steal()" });
    const svgPicture = new Node("img", { src: "data:image/svg+xml,<svg onload=steal()>" });
    const root = new Node("div", {}, [
      script,
      frame,
      handler,
      new Node("svg", {}, [svgLink, new Node("foreignObject")]),
      picture,
      svgPicture,
    ]);
    defuse(root);
    expect(root.querySelectorAll("script, iframe, foreignObject").length).toBe(0);
    expect(handler.attrs.has("onclick")).toBe(false);
    expect(handler.attrs.get("class")).toBe("run");
    expect(svgLink.attrs.has("xlink:href")).toBe(false);
    expect(picture.attrs.get("src")).toBe("blob:https://academy.test/1");
    expect(picture.attrs.has("onerror")).toBe(false);
    expect(svgPicture.attrs.has("src")).toBe(false);
  });
});

describe("addresses and types from outside", () => {
  it("accepts web addresses only", () => {
    expect(isWebAddress("https://lms.example.org/return")).toBe(true);
    expect(isWebAddress("http://localhost:8080/")).toBe(true);
    for (const v of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,x",
      "vbscript:x",
      "/relative",
      "",
      null,
      undefined,
    ])
      expect(isWebAddress(v)).toBe(false);
  });

  it("opens only types that can't run script", () => {
    expect(isViewableType("application/pdf")).toBe(true);
    expect(isViewableType("text/plain; charset=utf-8")).toBe(true);
    for (const t of ["text/html", "image/svg+xml", "application/xhtml+xml", "text/xml", "application/octet-stream", ""])
      expect(isViewableType(t)).toBe(false);
  });
});
