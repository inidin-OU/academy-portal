"use client";

/** The trainer list and the "about us" section below an organisation's public catalog. */

import Link from "next/link";
import type { PublicOrganisation, PublicTrainer } from "@academy/contracts";
import { OrganisationLegalLinks, publishedLegal } from "@/components/organisation-legal";
import { useI18n } from "@/lib/i18n";
import { ContentLink } from "@/components/external-link";
import { Avatar } from "../avatar";

/** Trainers who chose to be listed, each linking to their profile page. */
export function TrainerList({ slug, trainers }: { slug: string; trainers: PublicTrainer[] }) {
  const { t } = useI18n();
  return (
    <section className="border-t border-slate-200 bg-slate-50/60" aria-labelledby="catalog-trainers-title">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <h2 id="catalog-trainers-title" className="mb-6 text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
          {t("catalog.trainers.heading")}
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {trainers.map((tr) => (
            <li key={tr.id} className="flex min-w-0">
              <Link
                href={`/o/${encodeURIComponent(slug)}/trainer/${tr.id}`}
                className="flex w-full min-w-0 items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              >
                <Avatar name={tr.name} url={tr.avatarUrl} size="lg" />
                <span className="min-w-0">
                  <span className="block font-semibold break-words text-brand-600">{tr.name}</span>
                  {tr.headline && <span className="mt-1 block text-sm break-words text-slate-500">{tr.headline}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** "https://www.example.com/path" → "example.com/path", for showing a link. */
const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");

/** The organisation's "about us" text and contact details, when it has any. */
export function AboutOrganisation({ organisation }: { organisation: PublicOrganisation }) {
  const { t } = useI18n();
  const { about, website, email, phone, links } = organisation;
  const contacts = [
    website && { label: t("catalog.about.website"), href: website, text: shortUrl(website), external: true },
    email && { label: t("catalog.about.email"), href: `mailto:${email}`, text: email, external: false },
    phone && {
      label: t("catalog.about.phone"),
      href: `tel:${phone.replace(/[^\d+]/g, "")}`,
      text: phone,
      external: false,
    },
    ...links.map((l) => ({ label: l.label, href: l.url, text: shortUrl(l.url), external: true })),
  ].filter((c): c is { label: string; href: string; text: string; external: boolean } => Boolean(c));
  const legal = publishedLegal(organisation.legal).length > 0;
  if (!about && contacts.length === 0 && !legal) return null;
  return (
    <section className="border-t border-slate-200" aria-labelledby="catalog-about-title">
      <div
        className={`mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 sm:py-16 ${about && (contacts.length || legal) ? "lg:grid-cols-[1.6fr_1fr]" : ""}`}
      >
        {about && (
          <div className="min-w-0">
            <h2 id="catalog-about-title" className="mb-4 text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
              {t("catalog.about.heading", { organisation: organisation.name })}
            </h2>
            <div className="max-w-prose space-y-4 leading-relaxed text-slate-600">
              {about.split(/\n\s*\n/).map((para, i) => (
                <p key={i} className="whitespace-pre-line break-words">
                  {para}
                </p>
              ))}
            </div>
          </div>
        )}
        {(contacts.length > 0 || legal) && (
          <div className="min-w-0">
            <h2
              id={about ? undefined : "catalog-about-title"}
              className="mb-4 text-xl font-bold tracking-tight text-brand-600"
            >
              {t("catalog.about.contact")}
            </h2>
            <dl className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              {contacts.map((c, i) => (
                <div key={i} className="min-w-0">
                  <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{c.label}</dt>
                  <dd className="truncate">
                    {c.external ? (
                      <ContentLink href={c.href} nofollow className="font-medium text-teal-700 hover:underline">
                        {c.text}
                      </ContentLink>
                    ) : (
                      <a href={c.href} className="font-medium text-teal-700 hover:underline">
                        {c.text}
                      </a>
                    )}
                  </dd>
                </div>
              ))}
              {legal && (
                <div className="min-w-0">
                  <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    <Link href={`/o/${encodeURIComponent(organisation.slug)}/legal`} className="hover:underline">
                      {t("catalog.legal.heading")}
                    </Link>
                  </dt>
                  <dd>
                    <OrganisationLegalLinks
                      slug={organisation.slug}
                      organisation={organisation.name}
                      legal={organisation.legal}
                    />
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
