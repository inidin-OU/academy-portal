"use client";
import type { KitVersion } from "@academy/contracts";
import { MaterialThumb } from "@/components/material-shop";
import { money } from "@/components/creative/money";
import { useI18n } from "@/lib/i18n";
import { ContentLink } from "@/components/external-link";

/**
 * The lines of a kit (ADR 0086, 0199). A package shows what each participant gets, with prices
 * and shops for its trainers only; a list to get oneself shows everyone the picture, the
 * reference price and the shop, which is a suggestion: nobody has to buy there.
 */
export function KitItems({ kit, manage }: { kit: KitVersion; manage: boolean }) {
  const { t, locale } = useI18n();
  const self = kit.delivery === "self";
  const shops = self || manage,
    prices = self || manage;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {kit.items.map((i, n) => (
        <li key={n} className="flex gap-3 py-2">
          <MaterialThumb picture={i.picture} size={self ? "h-16 w-16" : "h-10 w-10"} />
          <div className="min-w-0 flex-1 text-sm">
            <p>
              <span className="font-medium">{i.name}</span>{" "}
              <span className="text-slate-500">
                · {i.quantity} {i.unit}
              </span>
            </p>
            {i.note && <p className="text-xs text-slate-500">{i.note}</p>}
            {prices && i.unitPriceCents !== null && (
              <p className="text-xs">
                {t(self ? "creative.kits.aboutPrice" : "creative.kits.unitPrice", {
                  amount: money(i.unitPriceCents, kit.currency, locale),
                })}
              </p>
            )}
            {shops && i.link && (
              <ContentLink
                href={i.link}
                nofollow
                className="text-xs font-medium text-brand-600 underline-offset-2 hover:underline"
              >
                {t("creative.kits.atShop", { site: hostOf(i.link) })}
              </ContentLink>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
