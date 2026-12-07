"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HANDBOOKS, handbookUrl, headingsOf, type Handbook, type HandbookId } from "@/help/handbooks";
import { HelpTabs } from "@/components/help-tabs";
import { AUDIENCE, placeOf, type Place } from "@/help/place";
import { alternatives } from "@/help/synonyms";
import { HelpMarkdown, headingId, type AsideTitles } from "@/components/help-markdown";
import { HelpSections, sectionsOf } from "@/components/help-sections";
import { Button, Input } from "@/components/ui";
import { OPEN_WELCOME } from "@/components/welcome-wizard";
import { MascotStill } from "@/components/mascot";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useManages } from "@/lib/manages";
import { useI18n } from "@/lib/i18n";

/** The handbooks' icons, as at the top of the docs site's navigation. */
const ICONS: Record<HandbookId, ReactNode> = {
  learn: <path d="M22 10 12 5 2 10l10 5 10-5ZM6 12v5c3 2 9 2 12 0v-5" />,
  teach: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  manage: <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4" />,
};

/** The words of a search, each of which a page must contain. */
const words = (q: string) =>
  q
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1);

/** A page's text for the search and its excerpt: the Markdown without its marks and pictures. */
const plain = (markdown: string) =>
  markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/^:::.*$/gm, "")
    .replace(/[*_#>`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Help: one handbook per role (ADR 0274), the same pages as the docs site and shown as it shows them:
 * the navigation in the Academy's navy with the handbooks on top and the pages in groups, one page at a
 * time, "On this page" beside it. Everyone sees the learners' handbook; trainers and an organisation's
 * administrators also theirs, and start there. The search covers only the handbooks shown.
 */
export default function HelpPage() {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const user = session?.user;
  // The management handbook for everyone with a management screen: administrators, HR, accounting,
  // team leads.
  const manages = useManages();
  const teaches = can(user, "teach");
  // Kept per role, so a refreshed session with the same roles loads and searches nothing anew.
  const allowed = useMemo(
    () => HANDBOOKS.filter((h) => h === "learn" || (h === "teach" && teaches) || (h === "manage" && manages)),
    [teaches, manages],
  );
  const own: HandbookId = manages ? "manage" : teaches ? "teach" : "learn";
  const [books, setBooks] = useState<Partial<Record<HandbookId, Handbook>>>({});
  const [place, setPlace] = useState<Place | null>(null);
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState(false);
  const [docsSite, setDocsSite] = useState<string | null>(null);
  const signedIn = !!session;

  useEffect(() => {
    if (!signedIn) return;
    let gone = false;
    setFailed(false);
    Promise.all(
      allowed.map(async (id) => {
        const res = await fetch(handbookUrl(id));
        if (!res.ok) throw new Error(String(res.status));
        return [id, (await res.json()) as Handbook] as const;
      }),
    )
      .then((list) => {
        if (gone) return;
        const loaded = Object.fromEntries(list) as Partial<Record<HandbookId, Handbook>>;
        setBooks(loaded);
        // A deep link (/help#my-courses, /help#integrations/ai, or #trainers as before) opens its page.
        setPlace(placeOf(window.location.hash, loaded) ?? { book: own, page: "" });
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
    // The handbooks to load change with the person's roles.
  }, [allowed, own, signedIn]);

  // Links in the navigation, "On this page" and from other screens change the address's "#…".
  useEffect(() => {
    const follow = () => {
      const next = placeOf(window.location.hash, books);
      if (next) {
        setQuery("");
        setPlace(next);
      }
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [books]);

  // A new page starts at its top; a part of a page is scrolled to.
  useEffect(() => {
    if (!place) return;
    const target = place.part ? document.getElementById(headingId(place.part)) : null;
    if (!target) {
      window.scrollTo({ top: 0 });
      return;
    }
    target.scrollIntoView();
    // Pictures above it that are still loading would push the part down: once they are there, scroll again.
    const above = [...document.querySelectorAll<HTMLImageElement>("article img")].filter(
      (img) => !img.complete && img.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    if (above.length)
      void Promise.all(above.map((img) => img.decode().catch(() => {}))).then(() => target.scrollIntoView());
  }, [place]);

  // The docs site with every handbook, where the installation has one (ADR 0274).
  const token = session?.token ?? null;
  useEffect(() => {
    if (!token) return;
    api.publicDocs(token).then(
      (d) => setDocsSite(d.siteUrl),
      () => setDocsSite(null),
    );
  }, [token]);

  const results = useMemo(() => {
    const w = words(query);
    if (!w.length) return [];
    return allowed.flatMap((id) =>
      (books[id]?.pages ?? []).flatMap((p) => {
        const text = plain(p.markdown);
        const hay = `${p.title} ${text}`.toLowerCase();
        // A German word of the interface also finds its English words (help/synonyms.ts).
        const found = w.map((x) => alternatives(x).find((a) => hay.includes(a)));
        if (found.some((f) => f === undefined)) return [];
        const at = Math.max(0, text.toLowerCase().indexOf(found[0]!) - 60);
        return [
          {
            book: id,
            page: p,
            excerpt: (at ? "… " : "") + text.slice(at, at + 180) + (text.length > at + 180 ? " …" : ""),
          },
        ];
      }),
    );
  }, [query, books, allowed]);

  if (!session) return null;
  const book = place ? books[place.book] : undefined;

  async function restartWelcome() {
    if (!session) return;
    await api.saveOnboarding(session.token, { done: false }).catch(() => {});
    window.dispatchEvent(new Event(OPEN_WELCOME));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        {/* The mascot with the help area's tools; it only decorates (ADR 0373). */}
        <MascotStill slot="role.help.pose" size={64} className="hidden sm:block" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl dark:text-white">
            {t("help.title")}
          </h1>
          <span
            className="mt-2.5 block h-1 w-12 rounded-full bg-linear-to-r from-teal-500 via-sky-400 to-amber-400"
            aria-hidden
          />
          <p className="mt-3 max-w-2xl text-slate-600 dark:text-slate-400">{t("help.subtitle")}</p>
        </div>
        <Button variant="secondary" onClick={() => void restartWelcome()}>
          {t("help.restartWelcome")}
        </Button>
      </div>
      <HelpTabs />
      {/* The handbooks are English only for now (ADR 0274); the help's own texts follow the person's language. */}
      {locale !== "en" && <p className="text-sm text-slate-500 dark:text-slate-400">{t("help.englishOnly")}</p>}
      {failed && <p className="text-sm text-red-600">{t("help.loadFailed")}</p>}
      {book && place && (
        <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_13rem]">
          <Navigation
            books={books}
            allowed={allowed}
            place={place}
            query={query}
            onQuery={setQuery}
            docsSite={docsSite}
          />
          {query.trim() ? (
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t("help.results", { count: results.length })}{" "}
                {t("help.searchedIn", {
                  handbooks: allowed.map((id) => t(`help.audiences.${AUDIENCE[id]}`)).join(", "),
                })}
              </p>
              <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {results.map((r) => (
                  <li key={`${r.book}/${r.page.id}`} className="py-3">
                    <a href={`#${r.page.id}`} className="block">
                      <span className="font-medium text-brand-600 hover:underline dark:text-sky-300">
                        {r.page.title}
                      </span>
                      {allowed.length > 1 && (
                        <span className="ml-2 text-xs text-slate-400">{t(`help.audiences.${AUDIENCE[r.book]}`)}</span>
                      )}
                      <span className="mt-0.5 block text-sm text-slate-600 dark:text-slate-300">{r.excerpt}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <Article book={book} place={place} shown={allowed} docsSite={docsSite} />
          )}
        </div>
      )}
    </div>
  );
}

/** The navigation as on the docs site: navy, the search and the handbooks on top, then the pages in their groups. */
function Navigation({
  books,
  allowed,
  place,
  query,
  onQuery,
  docsSite,
}: {
  books: Partial<Record<HandbookId, Handbook>>;
  allowed: HandbookId[];
  place: Place;
  query: string;
  onQuery: (q: string) => void;
  docsSite: string | null;
}) {
  const { t } = useI18n();
  const nav = useRef<HTMLElement>(null);
  const book = books[place.book]!;
  const labelOf = (id: string) => (id ? book.pages.find((p) => p.id === id)?.label : book.title) ?? id;
  const link = (on: boolean) =>
    `block rounded-md px-3 py-1.5 text-sm transition ${on ? "bg-white/12 font-semibold text-white shadow-[inset_3px_0_0_#1fb5b0]" : "text-[#dbe5f3] hover:bg-white/6 hover:text-white"}`;
  // On a phone the navigation folds away under one button, as on the docs site; choosing a page folds it again.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [place.book, place.page]);
  // The open page stays in sight in the navigation, as on the docs site (the page itself doesn't move).
  useEffect(() => {
    const box = nav.current;
    const current = box?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!box || !current) return;
    const top = current.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 40) box.scrollTop = top - box.clientHeight / 3;
  }, [place.book, place.page]);
  return (
    <nav
      ref={nav}
      aria-label={t("help.contents")}
      data-testid="help-navigation"
      className="help-nav thin-scroll max-h-[70dvh] overflow-y-auto rounded-2xl bg-linear-to-b from-[#1a3865] to-[#142c50] p-3 text-[#dbe5f3] shadow-sm lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start"
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm text-white lg:hidden"
      >
        <span>
          <span className="block text-[0.72rem] font-bold tracking-[0.08em] text-[#9fe3df] uppercase">
            {t("help.contents")}
          </span>
          {labelOf(place.page)}
        </span>
        <span aria-hidden className={`transition ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      <div className={`${open ? "mt-3" : "hidden"} lg:mt-0 lg:block`}>
        <Input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={t("help.search")}
          aria-label={t("help.search")}
          className="border-white/15 bg-white/8 text-white placeholder:text-[#8fa6c8] focus:border-teal-400 dark:border-white/15 dark:bg-white/8"
        />
        {allowed.length > 1 && (
          <ul className="mt-3 space-y-1 border-b border-white/10 pb-3" aria-label={t("help.handbooks")}>
            {allowed.map((id) => {
              const on = id === place.book;
              return (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    aria-current={on ? "true" : undefined}
                    className={`flex items-center gap-3 rounded-md px-2 py-1.5 text-sm ${on ? "font-semibold text-white" : "text-[#dbe5f3] hover:bg-white/6 hover:text-white"}`}
                  >
                    <span
                      className={`grid size-8 shrink-0 place-items-center rounded-lg border ${on ? "border-[#1fb5b0] bg-[#1fb5b0] text-[#0f1a2e]" : "border-white/15 bg-white/8 text-white"}`}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="size-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden
                      >
                        {ICONS[id]}
                      </svg>
                    </span>
                    {t(`help.audiences.${AUDIENCE[id]}`)}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-3 space-y-4">
          {book.groups.map((g) => (
            <div key={g.label}>
              <p className="px-3 pb-1 text-[0.72rem] font-bold tracking-[0.08em] text-[#9fe3df] uppercase">{g.label}</p>
              <ul className="space-y-0.5">
                {g.pages.map((id) => {
                  const on = !query.trim() && id === place.page;
                  return (
                    <li key={id || "start"}>
                      <a href={`#${id || place.book}`} aria-current={on ? "page" : undefined} className={link(on)}>
                        {labelOf(id)}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {docsSite && (
          <a
            href={`${docsSite}/en/`}
            target="_blank"
            rel="noopener"
            title={t("help.allHandbooksHint")}
            className="mt-4 block border-t border-white/10 px-3 pt-3 text-sm text-[#9fe3df] hover:text-white"
          >
            {t("help.allHandbooks")} ↗
          </a>
        )}
      </div>
    </nav>
  );
}

/** One page of a handbook, as the docs site shows it: title, text, previous and next, "On this page" beside it. */
function Article({
  book,
  place,
  shown,
  docsSite,
}: {
  book: Handbook;
  place: Place;
  shown: HandbookId[];
  docsSite: string | null;
}) {
  const { t } = useI18n();
  const page = place.page ? book.pages.find((p) => p.id === place.page) : undefined;
  const title = page?.title ?? book.title;
  const markdown = page?.markdown ?? book.intro;
  const group = book.groups.find((g) => g.pages.includes(place.page))?.label;
  const order = book.groups.flatMap((g) => g.pages);
  const at = order.indexOf(place.page);
  const labelOf = (id: string) => (id ? book.pages.find((p) => p.id === id)?.label : book.title) ?? id;
  const prev = at > 0 ? order[at - 1] : undefined;
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : undefined;
  const headings = headingsOf(markdown);
  const parts = useMemo(() => sectionsOf(markdown), [markdown]);
  const asideTitles: AsideTitles = {
    tip: t("help.aside.tip"),
    note: t("help.aside.note"),
    caution: t("help.aside.caution"),
    danger: t("help.aside.danger"),
  };
  const self = place.page || place.book;
  const tocLink =
    "-ml-px block border-l-2 border-transparent text-slate-600 hover:border-teal-500 hover:text-brand-600 dark:text-slate-300";
  return (
    <>
      <article className="min-w-0 space-y-4">
        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          {group && (
            <p className="text-xs font-semibold tracking-wide text-teal-600 uppercase dark:text-teal-400">{group}</p>
          )}
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl dark:text-white">{title}</h2>
          <span
            className="mt-2.5 mb-6 block h-1 w-12 rounded-full bg-linear-to-r from-teal-500 via-sky-400 to-amber-400"
            aria-hidden
          />
          <div className="text-[15px]">
            <HelpMarkdown
              key={self}
              enlarge={t("help.enlarge")}
              asideTitles={asideTitles}
              shown={shown}
              docsSite={docsSite}
            >
              {parts.intro}
            </HelpMarkdown>
          </div>
        </header>
        <HelpSections key={self} sections={parts.sections} part={place.part} shown={shown} docsSite={docsSite} />
        {(prev !== undefined || next !== undefined) && (
          <nav className="grid gap-3 pt-2 sm:grid-cols-2" aria-label={`${t("help.previous")} / ${t("help.next")}`}>
            {prev !== undefined ? (
              <a
                href={`#${prev || book.id}`}
                className="rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-600 dark:border-slate-700 dark:bg-slate-900"
              >
                <span className="block text-xs text-slate-500">← {t("help.previous")}</span>
                <span className="font-medium text-brand-600 dark:text-sky-300">{labelOf(prev)}</span>
              </a>
            ) : (
              <span />
            )}
            {next !== undefined && (
              <a
                href={`#${next || book.id}`}
                className="rounded-xl border border-slate-200 bg-white p-4 text-right hover:border-brand-600 dark:border-slate-700 dark:bg-slate-900"
              >
                <span className="block text-xs text-slate-500">{t("help.next")} →</span>
                <span className="font-medium text-brand-600 dark:text-sky-300">{labelOf(next)}</span>
              </a>
            )}
          </nav>
        )}
      </article>
      {headings.length > 0 && (
        <nav aria-label={t("help.onThisPage")} className="hidden text-sm xl:sticky xl:top-20 xl:block xl:self-start">
          <p className="mb-2 font-semibold text-slate-900 dark:text-slate-100">{t("help.onThisPage")}</p>
          <ul className="space-y-1.5 border-l border-slate-200 dark:border-slate-700">
            <li>
              <a href={`#${self}`} className={`${tocLink} pl-3`}>
                {title}
              </a>
            </li>
            {headings.map((h) => (
              <li key={h.id}>
                <a href={`#${self}/${h.id}`} className={`${tocLink} ${h.level === 3 ? "pl-6" : "pl-3"}`}>
                  {h.text}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
}
