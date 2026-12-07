import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Markdown, ownPicture } from "@/components/markdown";
import { RichText } from "@/components/presentations/rich-text";
import { I18nProvider } from "@/lib/i18n";
import en from "@/lib/i18n/messages/en/common";
import { externalHost, LEAVE_NOTICE_KEY, leaveTo, type LeaveDeps } from "./external-links";

/** Links to other websites in what people and trainers write (ADR 0336). */
const here = "https://academy.example.com";

describe("which links lead away", () => {
  it("names the other site's host for http(s) links to another origin only", () => {
    expect(externalHost("https://www.example.org/page?x=1", here)).toBe("www.example.org");
    expect(externalHost("http://other.example.net", here)).toBe("other.example.net");
    // Our own pages, relative links, anchors, mail and anything else stay as they are.
    for (const inside of [
      "https://academy.example.com/courses/1",
      "/courses/1",
      "#top",
      "mailto:a@example.org",
      "javascript:alert(1)",
      "",
      null,
    ]) {
      expect(externalHost(inside, here), String(inside)).toBeNull();
    }
  });
});

describe("the notice before leaving", () => {
  const deps = (answer: { ok: boolean; quiet: boolean }, stored: Record<string, string> = {}) => {
    const storage = {
      getItem: (k: string) => stored[k] ?? null,
      setItem: (k: string, v: string) => void (stored[k] = v),
    };
    return { here, storage, ask: vi.fn(async () => answer), open: vi.fn(), stored } satisfies LeaveDeps & {
      stored: Record<string, string>;
    };
  };

  it("names the site, and opens it only when the person goes on", async () => {
    const go = deps({ ok: true, quiet: false });
    expect(await leaveTo("https://www.example.org/x", go)).toBe("opened");
    expect(go.ask).toHaveBeenCalledWith("www.example.org");
    expect(go.open).toHaveBeenCalledWith("https://www.example.org/x");
    const stay = deps({ ok: false, quiet: false });
    expect(await leaveTo("https://www.example.org/x", stay)).toBe("stayed");
    expect(stay.open).not.toHaveBeenCalled();
  });

  it("can be switched off for the session, and never shows for our own pages", async () => {
    const quiet = deps({ ok: true, quiet: true });
    await leaveTo("https://www.example.org/x", quiet);
    expect(quiet.stored[LEAVE_NOTICE_KEY]).toBe("off");
    const later = deps({ ok: false, quiet: false }, quiet.stored);
    expect(await leaveTo("https://another.example.net/", later)).toBe("opened");
    expect(later.ask).not.toHaveBeenCalled();
    const inside = deps({ ok: true, quiet: false });
    expect(await leaveTo("/courses/1", inside)).toBe("inside");
    expect(inside.ask).not.toHaveBeenCalled();
    expect(inside.open).not.toHaveBeenCalled();
  });

  it("has its texts", () => {
    expect(en.leaving.title).toBe("You are leaving the Academy");
    expect(en.leaving.message).toContain("{host}");
  });
});

describe("links in rendered content", () => {
  const render = <P extends object>(node: (props: P) => ReactNode, props: P) =>
    renderToStaticMarkup(createElement(I18nProvider, null, createElement(node as (p: object) => ReactNode, props)));

  it("open in a new tab with no opener and no referrer in Markdown (lessons, messages, posts)", () => {
    const html = render(Markdown, { children: "See [the source](https://www.example.org/page)." });
    expect(html).toContain('href="https://www.example.org/page"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toMatch(/referrerpolicy="no-referrer"/i);
    // Text by anyone: also nofollow.
    const post = render(Markdown, { children: "[x](https://www.example.org/)", images: false });
    expect(post).toContain('rel="noopener noreferrer nofollow"');
    expect(post).toMatch(/referrerpolicy="no-referrer"/i);
  });

  it("does so in slides' rich text too", () => {
    const html = render(RichText, {
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Link", marks: [{ type: "link", attrs: { href: "https://www.example.org/" } }] },
            ],
          },
        ],
      },
    });
    expect(html).toMatch(/<a [^>]*href="https:\/\/www\.example\.org\/"[^>]*>/);
    expect(html).toMatch(/rel="noopener noreferrer"/);
    expect(html).toMatch(/referrerpolicy="no-referrer"/i);
  });

  it("loads pictures from our servers only; any other stays a link", () => {
    expect(ownPicture("/v1/files/x.png", "https://api.academy.example.com")).toBe(true);
    expect(ownPicture("https://api.academy.example.com/v1/x.png", "https://api.academy.example.com")).toBe(true);
    expect(ownPicture("data:image/png;base64,AAAA", "https://api.academy.example.com")).toBe(true);
    expect(ownPicture("https://tracker.example.org/pixel.gif", "https://api.academy.example.com")).toBe(false);
    expect(ownPicture("//tracker.example.org/pixel.gif", "https://api.academy.example.com")).toBe(false);
    const html = render(Markdown, { children: "![a pixel](https://tracker.example.org/pixel.gif)" });
    expect(html).not.toContain("<img");
    expect(html).toContain('href="https://tracker.example.org/pixel.gif"');
  });
});
