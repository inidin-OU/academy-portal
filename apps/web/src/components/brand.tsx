"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { siteUrl } from "@/lib/site-url";
import { useLegalDocuments } from "@/lib/legal";
import { useI18n } from "@/lib/i18n";
import { useOperator, usePortal } from "@/lib/portal";
import { apiUrl } from "@/lib/api";

/** Text on the surface the logo sits on: the menu and the header can have an organisation's own colour (ADR 0403). */
const TONE = { page: "text-brand-600", nav: "text-(--nav-strong)", head: "text-(--head-strong)" } as const;

/**
 * The operator's logo (ADR 0269), or the organisation's when its portal design is on and it has one (ADR 0403):
 * its own portal logo, else the logo of its public page, with its portal name. `size` is the logo height in pixels.
 */
export function BrandLogo({
  href = "/",
  size = 36,
  label = true,
  tone = "page",
}: {
  href?: string;
  size?: number;
  label?: boolean;
  tone?: keyof typeof TONE;
}) {
  const { brand: b } = usePortal();
  const operator = useOperator();
  // Without a logo of its own the organisation keeps the platform's logo; its colours apply all the same.
  if (b?.enabled && b.logoUrl)
    return (
      <Link href={href} className="flex min-w-0 items-center gap-2.5" aria-label={b.title}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={apiUrl(b.logoUrl)} alt="" style={{ height: size, maxWidth: 160 }} className="object-contain" />
        {label && <span className={`truncate text-sm font-semibold ${TONE[tone]}`}>{b.title}</span>}
      </Link>
    );
  const logo = operator.logo;
  // Without a logo: the product's name.
  if (!logo)
    return (
      <Link
        href={href}
        className={`flex min-w-0 shrink-0 items-center text-lg font-semibold tracking-tight ${TONE[tone]}`}
      >
        {operator.product}
      </Link>
    );
  const width = Math.round((logo.width / logo.height) * size);
  return (
    <Link href={href} className="flex min-w-0 shrink-0 items-center" aria-label={operator.product}>
      {/* A plain img: the logo comes from the API, nothing for next/image to optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={apiUrl(logo.url)} width={width} height={size} alt={logo.alt} className="shrink-0" />
    </Link>
  );
}

/** The four documents the signed-in footer links, each only while published (ADR 0283); the rest is under My account. */
const FOOTER_LEGAL = ["imprint", "privacy", "cookies", "terms"] as const;

/**
 * The portal's footer (ADR 0255): one quiet line on every page. Its legal links go to the website's
 * /legal/<document> (ADR 0282, ADR 0283): imprint, privacy, cookies and terms of use, only those
 * published under Legal texts in the admin console, and the contact point under the DSA (ADR 0331).
 * Nothing else: everything a person agreed to is under My account → Contracts (ADR 0281).
 */
export function SiteFooter({ className = "" }: { className?: string }) {
  const { t, today } = useI18n();
  const docs = useLegalDocuments();
  const operator = useOperator();
  const [site, setSite] = useState("");
  useEffect(() => setSite(siteUrl()), []);
  const link = "underline-offset-4 hover:text-brand-600 hover:underline";
  return (
    <footer
      className={`border-t border-slate-200 bg-white px-4 py-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 ${className}`}
    >
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-x-6 gap-y-2 text-center sm:flex-row sm:justify-between sm:text-left">
        <p>
          © {today().slice(0, 4)} {operator.company ?? operator.product}
        </p>
        <nav aria-label={t("common.legal")} className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          {FOOTER_LEGAL.filter((doc) => docs?.[doc]).map((doc) => (
            <a key={doc} href={`${site}/legal/${doc}`} className={link}>
              {t(`common.legalDocs.${doc}`)}
            </a>
          ))}
          <a href={`${site}/legal/contact-point`} className={link}>
            {t("common.contactPoint")}
          </a>
        </nav>
      </div>
    </footer>
  );
}
