// Formatted text: course content, posts and legal texts, as safe Markdown without HTML (ADR 0556).
import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ContentLink } from "@/components/external-link";
import { API_URL } from "@/lib/api-base";
import { LESSON_PICTURE } from "@/lib/signed-in-media";
import { MascotInline, MASCOT_TAG, remarkMascot } from "@/components/mascot/shortcode";
import { ProxiedImage } from "@/components/signed-in-media";
import { Callout } from "@/components/callout";
import { CodeBlock } from "@/components/code-block";
import { remarkCallouts } from "@/lib/markdown-callouts";

/**
 * Whether a picture's address is one of ours (the API, this page's own files, or made in the page):
 * the browser loads pictures from our servers only (ADR 0334, 0336); any other stays a link.
 */
export function ownPicture(src: string | undefined, api = API_URL): boolean {
  if (!src) return false;
  if (/^(data|blob):/i.test(src)) return true;
  if (src.startsWith("/") && !src.startsWith("//")) return true;
  try {
    return new URL(src).origin === new URL(api).origin;
  } catch {
    return false;
  }
}

/** The schemes a link (`href`) or a picture (`src`) may have; anything else is dropped (ADR 0556). */
const LINK_SCHEMES = new Set(["http", "https", "mailto"]);
const PICTURE_SCHEMES = new Set(["http", "https"]);

/**
 * The address a link or picture in written text may keep, or "" (ADR 0556). With a scheme: http,
 * https and, for links, mailto — in any case, whatever the text's entities made of it
 * (`javascript:`, `data:`, `vbscript:` and the rest are dropped). Without one: our own paths, anchors
 * and queries; never `//host` or `/\host`, which a browser reads as another site.
 */
export function markdownUrl(url: string, key: string): string {
  const colon = url.indexOf(":");
  const cut = url.search(/[/?#]/);
  if (colon !== -1 && (cut === -1 || colon < cut)) {
    const scheme = url.slice(0, colon).toLowerCase();
    return (key === "src" ? PICTURE_SCHEMES : LINK_SCHEMES).has(scheme) ? url : "";
  }
  return /^\s*([/\\]{2}|\\)/.test(url) ? "" : url;
}

const components: Components = {
  h1: ({ node: _, ...p }) => <h2 className="mt-6 mb-3 text-xl font-semibold first:mt-0" {...p} />,
  h2: ({ node: _, ...p }) => <h3 className="mt-6 mb-2 text-lg font-semibold first:mt-0" {...p} />,
  h3: ({ node: _, ...p }) => <h4 className="mt-4 mb-2 font-semibold first:mt-0" {...p} />,
  p: ({ node: _, ...p }) => <p className="my-3 leading-relaxed first:mt-0 last:mb-0" {...p} />,
  ul: ({ node: _, ...p }) => <ul className="my-3 list-disc space-y-1 pl-6" {...p} />,
  ol: ({ node: _, ...p }) => <ol className="my-3 list-decimal space-y-1 pl-6" {...p} />,
  // Links to other websites: a new tab, no referrer, the notice before leaving (ADR 0336).
  // A link whose address was dropped stays its words.
  a: ({ href, node: _, ...p }) =>
    href ? (
      <ContentLink href={href} className="text-brand-600 underline hover:text-brand-700" {...p} />
    ) : (
      <span>{p.children}</span>
    ),
  blockquote: ({ node: _, ...p }) => (
    <blockquote
      className="my-3 border-l-4 border-slate-200 pl-4 text-slate-600 dark:border-slate-700 dark:text-slate-400"
      {...p}
    />
  ),
  code: ({ className, node: _, ...p }) =>
    className ? (
      <code className={`${className} block`} {...p} />
    ) : (
      <code className="rounded bg-slate-100 px-1 py-0.5 text-[0.9em] dark:bg-slate-800" {...p} />
    ),
  pre: ({ node: _, ...p }) => (
    <pre className="my-3 overflow-x-auto rounded-lg bg-slate-950 p-3 text-sm text-slate-100" {...p} />
  ),
  table: ({ node: _, ...p }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm" {...p} />
    </div>
  ),
  th: ({ node: _, ...p }) => (
    <th className="border-b border-slate-200 px-2 py-1 text-left font-semibold dark:border-slate-700" {...p} />
  ),
  td: ({ node: _, ...p }) => <td className="border-b border-slate-100 px-2 py-1 dark:border-slate-800" {...p} />,
  img: ({ alt, src, node: _, ...p }) =>
    // A lesson's own picture is the API's and needs the session (ADR 0337): fetched with it, as covers are, with
    // the AI mark where its file says a model made it (ADR 0562). Another address under its path is none of ours.
    typeof src === "string" && LESSON_PICTURE.test(src) ? (
      <ProxiedImage src={`${API_URL}${src}`} alt={alt ?? ""} className="my-3 max-w-full rounded-lg" lazy markAi />
    ) : ownPicture(typeof src === "string" ? src : undefined) &&
      !(typeof src === "string" && src.startsWith("/v1/lesson-pictures/")) ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img alt={alt ?? ""} src={src} className="my-3 max-w-full rounded-lg" {...p} />
    ) : (
      <ContentLink href={typeof src === "string" ? src : undefined} nofollow className="text-brand-600 underline">
        {alt || String(src ?? "")}
      </ContentLink>
    ),
};

/** Text by anyone (the community board): images stay links, so a post can't load outside pictures or trackers. */
const linkedImages: Components = {
  ...components,
  a: ({ href, node: _, ...p }) =>
    href ? (
      <ContentLink href={href} nofollow className="text-brand-600 underline hover:text-brand-700" {...p} />
    ) : (
      <span>{p.children}</span>
    ),
  img: ({ alt, src }) => (
    <ContentLink href={typeof src === "string" ? src : undefined} nofollow className="text-brand-600 underline">
      {alt || String(src ?? "")}
    </ContentLink>
  ),
};

type Hast = { type: string; value?: string; tagName?: string; properties?: { className?: unknown }; children?: Hast[] };

/** The words of a piece of the page tree, as written. */
const textOf = (n: Hast | undefined): string =>
  n?.type === "text" ? (n.value ?? "") : (n?.children ?? []).map(textOf).join("");

/** The language a code block names after its ``` (`language-python` → `python`), or none. */
function languageOf(code: Hast | undefined): string | undefined {
  const names = code?.properties?.className;
  const found = (Array.isArray(names) ? names : []).find((c) => typeof c === "string" && c.startsWith("language-"));
  return typeof found === "string" ? found.slice("language-".length) : undefined;
}

/**
 * Course content (ADR 0368, 0592): its `:mascot-<name>:` codes become the mascot's faces, marked quotes callout
 * boxes and code blocks highlighted; quotes, tables and inline code take the course design's colours.
 */
const withMascot = {
  ...components,
  [MASCOT_TAG]: ({ name }: { name?: string }) => <MascotInline name={String(name ?? "")} />,
  aside: ({ node: _, children, ...p }: { node?: unknown; children?: ReactNode; "data-callout"?: unknown }) => (
    <Callout kind={p["data-callout"]}>{children}</Callout>
  ),
  pre: ({ node }: { node?: Hast }) => {
    const code = node?.children?.find((c) => c.tagName === "code");
    return <CodeBlock code={textOf(code)} language={languageOf(code)} />;
  },
  blockquote: ({ node: _, ...p }: { node?: unknown }) => (
    <blockquote className="my-3 border-l-4 border-course-line pl-4 text-course-text-soft" {...p} />
  ),
  code: ({ className, node: _, ...p }: { className?: string; node?: unknown }) => (
    <code
      className={className ? `${className} block` : "rounded bg-course-soft px-1 py-0.5 text-[0.9em] text-course-text"}
      {...p}
    />
  ),
  th: ({ node: _, ...p }: { node?: unknown }) => (
    <th className="border-b border-course-line px-2 py-1 text-left font-semibold text-course-heading" {...p} />
  ),
  td: ({ node: _, ...p }: { node?: unknown }) => <td className="border-b border-course-line px-2 py-1" {...p} />,
} as Components;

/**
 * Formatted text written by teachers (headings, lists, links, tables).
 * Raw HTML is not rendered, so content can't inject scripts. `mascot`: course content, whose
 * `:mascot-<name>:` codes show the mascot's faces (ADR 0368); never for legal texts or posts.
 */
export function Markdown({
  children,
  className,
  images = true,
  mascot = false,
}: {
  children: string;
  className?: string;
  images?: boolean;
  mascot?: boolean;
}) {
  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={mascot ? [remarkGfm, remarkMascot, remarkCallouts] : [remarkGfm]}
        urlTransform={markdownUrl}
        components={mascot && images ? withMascot : images ? components : linkedImages}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
