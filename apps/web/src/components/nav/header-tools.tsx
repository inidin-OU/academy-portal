"use client";

/** The tools in the portal's header beside the account menu: the search, the guide for the open page and the connection notice. */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { can, useAuth } from "@/lib/auth";
import { useManages } from "@/lib/manages";
import { useI18n } from "@/lib/i18n";
import { useConnectionState } from "@/lib/realtime";
import { useAddressHash } from "@/components/tabs";
import { adminPartOf, sectionsFor, useAdminScope } from "@/lib/admin-parts";
import { helpFor } from "@/lib/help-for";
import { navIcons } from "./icons";

/** Search in the header; Ctrl+K (or /) puts the cursor there. */
export function HeaderSearch() {
  const { t } = useI18n();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
  };
  return (
    <form onSubmit={submit} role="search" className="hidden w-full max-w-md sm:block">
      <label className="relative block">
        <span className="sr-only">{t("nav.search")}</span>
        <svg
          viewBox="0 0 24 24"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          ref={input}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("nav.searchPlaceholder")}
          className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-16 pl-9 text-sm focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded border border-slate-200 px-1.5 text-[10px] text-slate-400 dark:border-slate-700">
          {t("nav.searchKey")}
        </kbd>
      </label>
    </form>
  );
}

/** The handbook page that explains the open screen, for the person's roles (lib/help-for.ts); nothing where none does. */
export function HelpForPage() {
  const pathname = usePathname();
  const { session } = useAuth();
  const { t } = useI18n();
  const user = session?.user;
  // The open tab and its sub-tab count: Integrations → Teams, Slack & calendar has a guide of its own, and so
  // has Organisation → Profile → Public page (#profile/page); a sub-tab without one takes its tab's.
  const hash = useAddressHash();
  const manages = useManages();
  const scope = useAdminScope();
  // Without a topic in the address an administration page shows the person's first one, and that depends on the
  // roles (HR alone: Teams opens on Rules, People on Employment), so the guide is that topic's.
  const part = pathname.startsWith("/admin/") ? adminPartOf(pathname.slice("/admin/".length)) : undefined;
  const shown = hash || (part && sectionsFor(user, part, scope)?.[0]) || "";
  const href = helpFor(pathname, { teaches: can(user, "teach"), manages }, shown);
  if (!href) return null;
  return (
    <Link
      href={href}
      title={t("nav.helpForPage")}
      aria-label={t("nav.helpForPage")}
      className="grid size-9 place-items-center rounded-full text-(--head-muted) hover:bg-(--head-hover) hover:text-(--head-strong) dark:hover:bg-slate-800"
    >
      {navIcons["/help"]}
    </Link>
  );
}

/** Shown only when something is wrong: a working connection needs no badge. */
export function ConnectionNotice() {
  const state = useConnectionState();
  const { t } = useI18n();
  if (state === "open") return null;
  return (
    <span
      className="flex items-center gap-1.5 text-xs text-(--head-muted)"
      role="status"
      title={t(state === "closed" ? "common.offlineDot" : "common.connectingDot")}
    >
      <span className={`size-2 rounded-full ${state === "closed" ? "bg-slate-400" : "bg-amber-400"}`} aria-hidden />
      <span className="sr-only">{t(state === "closed" ? "common.offlineDot" : "common.connectingDot")}</span>
    </span>
  );
}
