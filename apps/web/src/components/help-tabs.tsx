"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";

/** Help's parts: the documentation, one's support tickets and one's reports of content (ADR 0332). */
export function HelpTabs() {
  const { t } = useI18n();
  const pathname = usePathname();
  const tabs = [
    { href: "/help", label: t("help.parts.docs"), on: pathname === "/help" },
    { href: "/help/tickets", label: t("help.parts.tickets"), on: pathname.startsWith("/help/tickets") },
    { href: "/help/reports", label: t("notices.mine.title"), on: pathname.startsWith("/help/reports") },
  ];
  return (
    <nav
      aria-label={t("help.title")}
      className="-mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 [scrollbar-width:none]"
    >
      {tabs.map((x) => (
        <Link
          key={x.href}
          href={x.href}
          aria-current={x.on ? "page" : undefined}
          className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm transition ${x.on ? "border-teal-500 font-semibold text-brand-600" : "border-transparent text-slate-500 hover:text-brand-600"}`}
        >
          {x.label}
        </Link>
      ))}
    </nav>
  );
}
