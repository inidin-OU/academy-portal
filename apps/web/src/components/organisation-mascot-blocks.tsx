"use client";

import Link from "next/link";
import type { OrganisationMascotBlock, OrganisationMascotView } from "@academy/contracts";
import { Card } from "@/components/ui";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSignedInMedia } from "@/components/signed-in-media";

const K = "admin.organisation.mascot.blocks";

/** One blocked picture or speech loop, fetched with the session from the global administrators' preview route (ADR 0375). */
function BlockedFile({ url, label, video }: { url: string; label: string; video?: boolean }) {
  const { src } = useSignedInMedia(apiUrl(url));
  return (
    <figure className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-amber-400 p-2 text-center dark:border-amber-700">
      {src ? (
        video ? (
          <video src={src} muted loop autoPlay playsInline className="size-20 object-contain" aria-label={label} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={label} width={80} height={80} className="size-20 object-contain" />
        )
      ) : (
        <span className="size-20 rounded-lg bg-slate-100 dark:bg-slate-800" />
      )}
      <figcaption>
        <code className="text-xs text-slate-500">{label}</code>
      </figcaption>
    </figure>
  );
}

/** What a block covers, as the global administrators may see it: the blocked part, or every part of a blocked set. */
function Preview({
  block,
  preview,
}: {
  block: OrganisationMascotBlock;
  preview: NonNullable<OrganisationMascotView["blockedPreview"]>;
}) {
  const { t } = useI18n();
  const stills = Object.entries(preview.stills).filter(
    ([slot]) => block.part === "set" || (block.part === "slot" && slot === block.key),
  );
  const speech = Object.entries(preview.speech).filter(
    ([variant]) => block.part === "set" || (block.part === "speech" && variant === block.key),
  );
  if (!stills.length && !speech.length) return null;
  return (
    <div className="space-y-1" data-testid="mascot-blocked-preview">
      <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{t(`${K}.previewOnlyYou`)}</p>
      <div className="flex flex-wrap gap-2">
        {stills.map(([slot, url]) => (
          <BlockedFile key={slot} url={url} label={slot} />
        ))}
        {speech.map(([variant, url]) => (
          <BlockedFile key={variant} url={url} label={`speech.${variant}`} video />
        ))}
      </div>
    </div>
  );
}

/**
 * What the platform blocked of the organisation's own mascot (ADR 0375): what, since when, why, that
 * only the platform lifts it, and the way to ask for a review. Nothing of the set is removed. The
 * global administrators also see a preview of what is blocked; nobody else of the organisation does.
 */
export function OrganisationMascotBlocks({ view }: { view: OrganisationMascotView }) {
  const { t, date } = useI18n();
  if (!view.blocks.length) return null;
  return (
    <Card className="space-y-3 border-amber-300 dark:border-amber-800" data-testid="mascot-blocks">
      <div>
        <h2 className="font-semibold">{t(`${K}.title`)}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t(`${K}.intro`)}</p>
      </div>
      {view.blocks.map((b) => (
        <div
          key={`${b.part}:${b.key ?? ""}`}
          className="space-y-1 text-sm"
          data-block={b.part === "set" ? "set" : `${b.part}:${b.key}`}
        >
          <p className="font-medium">
            {b.part === "set"
              ? t(`${K}.set`)
              : b.part === "slot"
                ? t(`${K}.slot`, { slot: b.key ?? "" })
                : t(`${K}.speech`, { variant: b.key ?? "" })}
          </p>
          <p className="text-slate-500">{t(`${K}.since`, { date: date(b.since) })}</p>
          <p>{t(`${K}.reason`, { facts: b.facts })}</p>
          <p>{t(b.ground === "law" ? `${K}.law` : `${K}.terms`, { rule: b.rule })}</p>
          {b.statement !== null && <p className="text-slate-500">{t(`${K}.statement`, { ref: b.statement })}</p>}
          {view.blockedPreview && <Preview block={b} preview={view.blockedPreview} />}
        </div>
      ))}
      <p className="text-sm">{t(`${K}.change`)}</p>
      <Link
        href="/help/tickets/new?category=complaint"
        className="text-sm font-semibold text-brand-600 hover:underline"
      >
        {t(`${K}.review`)}
      </Link>
    </Card>
  );
}
