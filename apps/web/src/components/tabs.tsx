"use client";

import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";

/** Fired when a page switches its tab in place (the menu listens). */
export const TAB_CHANGE = "academy:tabchange";

/**
 * The selected tab, kept in the address (`#settings`) so reloading or sharing the link opens the
 * same tab. Unknown or missing values fall back to the first tab. A tab may have tabs of its own
 * (`useSubTab`): they follow after a slash (`#ai/providers`), and only the part before it counts here.
 */
export function useTab<T extends string>(ids: readonly T[]): [T, (id: T) => void] {
  const [tab, setTab] = useState<T>(ids[0]!);
  const idsKey = ids.join(",");
  useEffect(() => {
    const read = () => {
      const hash = topOf(window.location.hash) as T;
      setTab(ids.includes(hash) ? hash : ids[0]!);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers often pass a fresh array literal each render; idsKey changes exactly when the list's contents do, so a new array with the same ids needs no new listener.
  }, [idsKey]);
  const select = useCallback((id: T) => {
    setTab(id);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${id}`);
    // replaceState fires no event: tell the menu, which marks the open tab.
    window.dispatchEvent(new Event(TAB_CHANGE));
  }, []);
  return [tab, select];
}

/**
 * A link to a tab of the page already open only sets the hash, which the page's tabs follow (a client-side
 * link to the same page changes the address without a hashchange).
 */
export function followHash(e: MouseEvent<HTMLAnchorElement>, href: string, pathname: string) {
  const [path, tab] = href.split("#");
  if (tab && path === pathname) {
    e.preventDefault();
    window.location.hash = tab;
  }
}

/** The page's tab in an address's hash: the part before a slash. */
export const topOf = (hash: string) => hash.replace(/^#/, "").split("/")[0] ?? "";

/**
 * The address's hash without "#", the page's tab and its sub-tab (`profile/page`), kept current when the
 * address, the page or one of its tabs changes (`topOf` of it is the page's tab).
 */
export function useAddressHash(): string {
  const pathname = usePathname();
  const [hash, setHash] = useState("");
  useEffect(() => {
    const read = () => setHash(window.location.hash.replace(/^#/, ""));
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener(TAB_CHANGE, read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener(TAB_CHANGE, read);
    };
  }, [pathname]);
  return hash;
}

/**
 * The tabs inside a page's tab, kept after a slash in the address (`#ai/providers`), so a link can
 * open them too. Choosing one keeps the page's tab; switching the page's tab starts them again at
 * the first. Unknown or missing values fall back to the first. `parent` is the page's tab where the caller knows
 * it: a choice on a page opened without a tab in the address then writes `#profile/page`, not `#page`.
 */
export function useSubTab<T extends string>(ids: readonly T[], parent?: string): [T, (id: T) => void] {
  const [tab, setTab] = useState<T>(ids[0]!);
  const idsKey = ids.join(",");
  useEffect(() => {
    const read = () => {
      const [top, after] = window.location.hash.replace(/^#/, "").split("/");
      // Without the page's tab in the address (a direct link, or a choice made before it was set:
      // `#branding`), the only part is the sub tab itself.
      const sub = (after ?? (ids.includes(top as T) ? top : undefined)) as T;
      setTab(ids.includes(sub) ? sub : ids[0]!);
    };
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener(TAB_CHANGE, read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener(TAB_CHANGE, read);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers often pass a fresh array literal each render; idsKey changes exactly when the list's contents do, so a new array with the same ids needs no new listener.
  }, [idsKey]);
  const select = useCallback(
    (id: T) => {
      setTab(id);
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}#${withSubTab(window.location.hash, id, parent)}`,
      );
      window.dispatchEvent(new Event(TAB_CHANGE));
    },
    [parent],
  );
  return [tab, select];
}

/**
 * The hash (without "#") after choosing the sub tab `id`: behind the page's tab (`profile/page`). `parent`, the
 * page's tab where the caller knows it, counts before the address, which names none before a first choice.
 */
export function withSubTab(hash: string, id: string, parent?: string): string {
  const top = parent || topOf(hash);
  return top ? `${top}/${id}` : id;
}

/**
 * A row of tabs under a page header; scrolls sideways on narrow screens instead of wrapping, without a
 * scrollbar (the active tab's underline overlaps the border by a pixel, which would otherwise add one).
 */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="-mx-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((x) => (
        <button
          key={x.id}
          type="button"
          role="tab"
          id={`tab-${x.id}`}
          aria-selected={value === x.id}
          onClick={() => onChange(x.id)}
          className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm transition ${
            value === x.id
              ? "border-teal-500 font-semibold text-brand-600"
              : "border-transparent text-slate-500 hover:text-brand-600"
          }`}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Tabs as small pills: for the tabs inside a page's tab, so they read as a second level under the
 * page's own row. A number beside a label (entries, things to do) is optional.
 */
export function PillTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { id: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
      {tabs.map((x) => (
        <button
          key={x.id}
          type="button"
          role="tab"
          aria-selected={value === x.id}
          onClick={() => onChange(x.id)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition ${
            value === x.id
              ? "border-brand-600 bg-brand-600 font-semibold text-white"
              : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-brand-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          }`}
        >
          {x.label}
          {x.count !== undefined && (
            <span
              className={`rounded-full px-1.5 text-xs ${value === x.id ? "bg-white/20" : "bg-slate-100 dark:bg-slate-800"}`}
            >
              {x.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * A page's parts as a list on the left (one shown at a time), for pages with many parts; on a
 * phone it becomes the row of tabs. Each entry may show a short line under its name (its state).
 */
export function SideNav<T extends string>({
  items,
  value,
  onChange,
  label,
  children,
}: {
  items: { id: T; label: ReactNode; meta?: ReactNode; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-4 md:grid md:grid-cols-[14rem_minmax(0,1fr)] md:gap-6 md:space-y-0">
      <div className="md:hidden">
        <TabBar
          tabs={items.map((i) => ({ id: i.id, label: i.label }))}
          value={value}
          onChange={onChange}
          label={label}
        />
      </div>
      <nav aria-label={label} className="hidden md:block">
        <ul className="sticky top-20 space-y-0.5">
          {items.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                aria-current={value === i.id ? "page" : undefined}
                onClick={() => onChange(i.id)}
                className={`flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  value === i.id
                    ? "bg-brand-50 font-semibold text-brand-700 dark:bg-brand-700/30 dark:text-brand-100"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block">{i.label}</span>
                  {i.meta && <span className="mt-0.5 block text-xs font-normal text-slate-500">{i.meta}</span>}
                </span>
                {i.count !== undefined && (
                  <span className="rounded-full bg-slate-100 px-1.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {i.count}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
