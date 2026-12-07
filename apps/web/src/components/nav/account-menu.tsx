"use client";

/** The account menu in the header: who is signed in, their other organisations and accounts, their account pages, the language and signing out. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AuthResponse, MyOrganisation } from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRoleNames } from "@/lib/roles";
import { useI18n } from "@/lib/i18n";
import { LanguagePicker } from "@/components/language-picker";
import { Avatar } from "@/components/avatar";
import { followHash } from "@/components/tabs";
import { ACCOUNT_LINKS, homeOf } from "@/lib/nav/routes";

const DIVIDER = "my-1 border-t border-slate-100 dark:border-slate-800";
const HEADING = "px-3 pt-1 text-xs font-medium uppercase tracking-wide text-slate-400";

/** The person's organisations, to switch without signing in again; shown when there is more than one. */
function OrganisationChoice({ orgs, onSwitch }: { orgs: MyOrganisation[]; onSwitch: (slug: string) => void }) {
  const { t } = useI18n();
  if (orgs.length <= 1) return null;
  return (
    <>
      <div className={DIVIDER} />
      <p className={HEADING}>{t("nav.organisations")}</p>
      {orgs.map((o) => (
        <button
          key={o.slug}
          role="menuitemradio"
          aria-checked={o.current}
          disabled={o.current}
          // Some organisations are entered only through their company sign-in.
          onClick={() => (o.companySignIn ? window.location.assign(o.companySignIn) : onSwitch(o.slug))}
          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 disabled:font-medium disabled:hover:bg-transparent dark:hover:bg-slate-800"
          data-testid={`switch-${o.slug}`}
        >
          <span aria-hidden className="w-4 text-teal-600">
            {o.current ? "✓" : ""}
          </span>
          <span className="min-w-0 flex-1 truncate">{o.name}</span>
          {o.companySignIn && (
            <span aria-hidden title={t("nav.companySignIn")}>
              🏢
            </span>
          )}
        </button>
      ))}
    </>
  );
}

/** Other accounts signed in on this device, named by their organisation; ended sessions drop out. */
function useAccountLabels(open: boolean) {
  const { others, forget } = useAuth();
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    for (const s of others) {
      if (s.kind === "account") continue;
      api.myOrganisations(s.token).then(
        (r) => setLabels((l) => ({ ...l, [s.token]: r.organisations.find((o) => o.current)?.name ?? "" })),
        (err: unknown) => err instanceof ApiRequestError && err.status === 401 && forget(s),
      );
    }
  }, [open, others, forget]);
  return labels;
}

/** The other accounts signed in on this device, and adding one. */
function OtherAccounts({ labels }: { labels: Record<string, string> }) {
  const { others, switchTo: switchAccount } = useAuth();
  const { t } = useI18n();
  const openOther = (s: AuthResponse) => {
    switchAccount(s);
    // A fresh start: everything on screen belonged to the other account.
    window.location.assign(homeOf(s));
  };
  return (
    <>
      {others.length > 0 && <p className={HEADING}>{t("nav.otherAccounts")}</p>}
      {others.map((s) => (
        <button
          key={s.token}
          role="menuitem"
          onClick={() => openOther(s)}
          className="flex w-full flex-col rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
          data-testid="other-account"
        >
          <span className="truncate">{s.kind === "account" ? t("nav.platformAccount") : (labels[s.token] ?? "…")}</span>
          <span className="truncate text-xs text-slate-500">{s.user.email}</span>
        </button>
      ))}
      <Link
        role="menuitem"
        href="/login?add=1"
        className="block rounded-md px-3 py-2 text-sm text-brand-600 hover:bg-slate-100 dark:hover:bg-slate-800"
        data-testid="add-account"
      >
        {t("nav.addAccount")}
      </Link>
    </>
  );
}

/** The person's organisations while the menu is open, and switching to one. */
function useOrganisations(open: boolean) {
  const { session, signIn } = useAuth();
  const [orgs, setOrgs] = useState<MyOrganisation[]>([]);
  const token = session?.token;
  useEffect(() => {
    if (!open || !token) return;
    api.myOrganisations(token).then(
      (r) => setOrgs(r.organisations),
      () => setOrgs([]),
    );
  }, [open, token]);
  const switchTo = async (slug: string) => {
    if (!token) return;
    try {
      const next = await api.switchOrganisation(token, slug);
      signIn(next);
      // A fresh start: everything on screen belonged to the other organisation.
      window.location.assign(homeOf(next));
    } catch {
      setOrgs([]);
    }
  };
  return { orgs, switchTo };
}

/** Closes the menu on a click outside it or on Escape. */
function useCloseOutside(open: boolean, setOpen: (open: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open, setOpen]);
  return ref;
}

export function AccountMenu({ onSignOut }: { onSignOut: () => void }) {
  const { session, others } = useAuth();
  const { t } = useI18n();
  const roleNames = useRoleNames();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { orgs, switchTo } = useOrganisations(open);
  const ref = useCloseOutside(open, setOpen);
  // Kept while the menu is closed, so the names show at once when it opens again.
  const labels = useAccountLabels(open);
  if (!session) return null;
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("nav.account")}
        className="rounded-full hover:ring-2 hover:ring-teal-500/40"
      >
        <Avatar name={session.user.name} url={session.user.avatarUrl} />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="px-3 py-2">
            <p className="truncate font-medium">{session.user.name}</p>
            <p className="truncate text-xs text-slate-500">{session.user.email}</p>
            <p className="mt-1 text-xs text-slate-500">{roleNames(session.user)}</p>
          </div>
          <OrganisationChoice orgs={orgs} onSwitch={(slug) => void switchTo(slug)} />
          <div className={DIVIDER} />
          <OtherAccounts labels={labels} />
          <div className={DIVIDER} />
          {ACCOUNT_LINKS.map((l) => (
            <Link
              key={l.href}
              role="menuitem"
              href={l.href}
              onClick={(e) => {
                followHash(e, l.href, pathname);
                setOpen(false);
              }}
              className="block rounded-md px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {t(l.label)}
            </Link>
          ))}
          <div className="px-3 py-2">
            <LanguagePicker />
          </div>
          <button
            role="menuitem"
            onClick={onSignOut}
            className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {t(others.length ? "nav.signOutAccount" : "nav.signOut")}
          </button>
        </div>
      )}
    </div>
  );
}
