import ReactMarkdown, { type Components } from "react-markdown";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import { ContentLink } from "@/components/external-link";
import { HANDBOOKS, slug, type HandbookId } from "@/help/handbooks";
import { handbookLink } from "@/help/place";
import { remarkFields } from "@/components/help-blocks";

/** A Markdown tree node, as far as the plugin below needs it. */
interface Node {
  type: string;
  name?: string;
  value?: string;
  children?: Node[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

const ASIDES = new Set(["tip", "note", "caution", "danger"]);

/**
 * The handbooks' blocks, as on the docs site (Starlight): `:::tip` and its kin become an <aside>.
 * Any other `:name` is put back as the text it was, so "10:30" or "Menu:Settings" stay readable.
 */
function remarkHandbook() {
  const walk = (node: Node) => {
    node.children = node.children?.flatMap((child): Node[] => {
      if (child.type === "containerDirective" && child.name && ASIDES.has(child.name)) {
        child.data = { hName: "aside", hProperties: { className: [`aside-${child.name}`] } };
      } else if (child.type === "textDirective" || child.type === "leafDirective") {
        return [{ type: "text", value: `:${child.name ?? ""}` }, ...(child.children ?? [])];
      }
      walk(child);
      return [child];
    });
  };
  return (tree: Node) => walk(tree);
}

/** An HTML tree node, as far as the plugin below needs it. */
interface Element {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Element[];
}

/** The element id of a heading: "help-" and its anchor as headingsOf (help/handbooks.ts) makes it. */
export const headingId = (anchor: string) => `help-${anchor}`;

/**
 * Anchors on the headings (## and ###) as the docs site makes them, a repeated heading with -1, -2 …;
 * done once on the tree, so "On this page" and deep links (/help#page/part) find them.
 */
function rehypeHeadingIds(options?: { before?: Record<string, number> }) {
  const text = (n: Element): string => (n.type === "text" ? (n.value ?? "") : (n.children ?? []).map(text).join(""));
  return (tree: Element) => {
    // A section shown on its own counts on from the headings above it, so its ids match headingsOf.
    const seen = new Map<string, number>(Object.entries(options?.before ?? {}));
    const walk = (n: Element) => {
      if (n.type === "element" && (n.tagName === "h2" || n.tagName === "h3")) {
        const base = slug(text(n));
        const k = seen.get(base) ?? 0;
        seen.set(base, k + 1);
        n.properties = { ...n.properties, id: headingId(k ? `${base}-${k}` : base) };
      }
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

type AsideKind = "tip" | "note" | "caution" | "danger";
const ASIDE_LOOK: Record<AsideKind, { tone: string; mark: string; d: string }> = {
  tip: {
    tone: "border-teal-400 bg-teal-50 text-teal-950 dark:bg-teal-950 dark:text-teal-100",
    mark: "text-teal-600",
    d: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3Z",
  },
  note: {
    tone: "border-sky-400 bg-sky-50 text-sky-950 dark:bg-sky-950 dark:text-sky-100",
    mark: "text-sky-600",
    d: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01",
  },
  caution: {
    tone: "border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100",
    mark: "text-amber-600",
    d: "M12 4 2.5 20h19L12 4ZM12 10v4M12 17h.01",
  },
  danger: {
    tone: "border-red-400 bg-red-50 text-red-950 dark:bg-red-950 dark:text-red-100",
    mark: "text-red-600",
    d: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 8v5M12 16h.01",
  },
};
const asideKind = (className: string | undefined): AsideKind => {
  const kind = /aside-(tip|note|caution|danger)/.exec(className ?? "")?.[1];
  return kind === "note" || kind === "caution" || kind === "danger" ? kind : "tip";
};
const PIN = "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z";

/** A line drawing of 24×24 in the text's colour. */
function Mark({ d, className }: { d: string; className: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

/** A paragraph that starts with **Where:**. */
function isWhere(node: Element | undefined): boolean {
  const first = node?.children?.find((c) => c.type !== "text" || (c.value ?? "").trim());
  return first?.tagName === "strong" && first.children?.[0]?.value === "Where:";
}

/** The titles of the tip, note, caution and danger blocks, in the person's language. */
export type AsideTitles = Record<AsideKind, string>;

function components(
  enlarge: string,
  asideTitles: AsideTitles,
  shown: readonly HandbookId[],
  docsSite: string | null,
): Components {
  return {
    h2: ({ node: _, ...p }) => (
      <h2 className="mt-10 mb-3 scroll-mt-24 text-xl font-semibold text-brand-600 first:mt-0 dark:text-white" {...p} />
    ),
    h3: ({ node: _, children, ...p }) => (
      <h3
        className="mt-8 mb-2 flex scroll-mt-24 items-center gap-2.5 text-lg font-semibold text-slate-900 first:mt-0 dark:text-slate-100"
        {...p}
      >
        <span aria-hidden className="h-5 w-1 shrink-0 rounded-full bg-teal-500" />
        <span>{children}</span>
      </h3>
    ),
    h4: ({ node: _, ...p }) => (
      <h4 className="mt-5 mb-1 font-semibold text-slate-900 first:mt-0 dark:text-slate-100" {...p} />
    ),
    // "**Where:** …" is the way to the page: set apart with a pin.
    p: ({ node, ...p }) =>
      isWhere(node as Element | undefined) ? (
        <p
          className="my-4 flex items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-slate-800 first:mt-0 dark:bg-slate-800 dark:text-slate-200"
          {...p}
        >
          <Mark d={PIN} className="mt-0.5 size-4 shrink-0 text-teal-600" />
          <span>{p.children}</span>
        </p>
      ) : (
        <p className="my-3 leading-relaxed text-slate-700 first:mt-0 last:mb-0 dark:text-slate-300" {...p} />
      ),
    ul: ({ node: _, ...p }) => (
      <ul className="my-3 list-disc space-y-1.5 pl-6 leading-relaxed text-slate-700 dark:text-slate-300" {...p} />
    ),
    // Numbered steps with a round number before each.
    ol: ({ node: _, ...p }) => (
      <ol
        className="my-4 list-none space-y-3 pl-0 leading-relaxed text-slate-700 [counter-reset:step] dark:text-slate-300 [&>li]:relative [&>li]:min-h-7 [&>li]:pl-10 [&>li]:[counter-increment:step] [&>li]:before:absolute [&>li]:before:top-0 [&>li]:before:left-0 [&>li]:before:flex [&>li]:before:size-6 [&>li]:before:items-center [&>li]:before:justify-center [&>li]:before:rounded-full [&>li]:before:bg-brand-600 [&>li]:before:text-xs [&>li]:before:font-semibold [&>li]:before:text-white [&>li]:before:content-[counter(step)]"
        {...p}
      />
    ),
    // A list of fields (help-blocks.ts): the name on the left, what it does on the right.
    dl: ({ node: _, className: __, ...p }) => (
      <dl
        className="my-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900"
        {...p}
      />
    ),
    div: ({ node: _, className, ...p }) =>
      className === "help-field" ? (
        <div className="grid gap-x-5 gap-y-0.5 px-4 py-2.5 sm:grid-cols-[minmax(8rem,13rem)_minmax(0,1fr)]" {...p} />
      ) : (
        <div className={className} {...p} />
      ),
    dt: ({ node: _, ...p }) => <dt className="font-semibold text-slate-900 dark:text-slate-100" {...p} />,
    dd: ({ node: _, className, ...p }) => (
      <dd
        className={`leading-relaxed text-slate-700 dark:text-slate-300 [&>ul]:mt-1.5 [&>ul]:mb-0 ${className === "help-field-wide" ? "sm:col-span-2" : ""}`}
        {...p}
      />
    ),
    strong: ({ node: _, ...p }) => <strong className="font-semibold text-slate-900 dark:text-slate-100" {...p} />,
    // Pages of the handbook stay in the help (a docs site link /en/learn/trash/ opens /help#trash); another
    // website goes through the notice (ADR 0336).
    // A page of a handbook the person isn't shown opens on the docs site, or stays plain text (help audit H13).
    a: ({ href, node: _, ...p }) => {
      if (href && /^https?:\/\//i.test(href))
        return (
          <ContentLink href={href} className="text-brand-600 underline hover:text-brand-700 dark:text-sky-300" {...p} />
        );
      const to = href ? handbookLink(href, shown, docsSite) : { href, site: false };
      if (!to) return <span>{p.children}</span>;
      return (
        <a
          href={to.href}
          {...(to.site ? { target: "_blank", rel: "noopener" } : {})}
          className="text-brand-600 underline hover:text-brand-700 dark:text-sky-300"
          {...p}
        />
      );
    },
    code: ({ node: _, ...p }) => (
      <code className="rounded bg-slate-100 px-1 py-0.5 text-[0.9em] dark:bg-slate-800" {...p} />
    ),
    pre: ({ node: _, ...p }) => (
      <pre
        className="my-4 overflow-x-auto rounded-xl bg-slate-900 p-4 text-sm text-slate-100 [&_code]:bg-transparent [&_code]:p-0"
        {...p}
      />
    ),
    table: ({ node: _, ...p }) => (
      <div className="my-5 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <table
          className="w-full text-left text-sm [&_td]:border-t [&_td]:border-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:bg-slate-50 [&_th]:px-3 [&_th]:py-2 [&_th]:text-xs [&_th]:font-semibold [&_th]:tracking-wide [&_th]:text-slate-600 [&_th]:uppercase dark:[&_td]:border-slate-800 dark:[&_th]:bg-slate-800 dark:[&_th]:text-slate-300"
          {...p}
        />
      </div>
    ),
    // `className` names the kind (aside-tip …): its colour, mark and title.
    aside: ({ className, node: _, children, ...p }) => {
      const kind = asideKind(className);
      const look = ASIDE_LOOK[kind];
      return (
        <aside
          className={`${className ?? ""} my-5 rounded-r-xl border-l-4 px-4 py-3 text-sm ${look.tone} [&_li]:text-inherit [&_p]:text-inherit [&_ul]:my-0`}
          {...p}
        >
          <span className="mb-1 flex items-center gap-1.5 font-semibold">
            <Mark d={look.d} className={`size-4 ${look.mark}`} />
            {asideTitles[kind]}
          </span>
          {children}
        </aside>
      );
    },
    img: ({ src, alt }) => {
      const url = typeof src === "string" ? src : undefined;
      return (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="my-5 block rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800"
          title={enlarge}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={alt ?? ""}
            className="w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700"
          />
          {alt ? <span className="block px-1 pt-2 text-center text-xs text-slate-500">{alt}</span> : null}
        </a>
      );
    },
  };
}

/** A handbook page (ADR 0274): Markdown written by the team, rendered without raw HTML. */
export function HelpMarkdown({
  children,
  enlarge,
  asideTitles,
  before,
  shown = HANDBOOKS,
  docsSite = null,
}: {
  children: string;
  enlarge: string;
  asideTitles: AsideTitles;
  /** How often each heading anchor came above this text (a section shown on its own). */
  before?: Record<string, number>;
  /** The handbooks the help shows the person; a link into another one goes to the docs site. */
  shown?: readonly HandbookId[];
  docsSite?: string | null;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkDirective, remarkHandbook, remarkFields]}
      rehypePlugins={[[rehypeHeadingIds, { before }]]}
      components={components(enlarge, asideTitles, shown, docsSite)}
    >
      {children}
    </ReactMarkdown>
  );
}
