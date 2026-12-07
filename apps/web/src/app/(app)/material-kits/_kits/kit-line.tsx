"use client";

/** One line of the kit editor: the thing, how many per person, unit, price, note, shop and picture. */

import { type Dispatch, type SetStateAction } from "react";
import { type KitInput, type KitItem } from "@academy/contracts";
import { Button, Field, Input } from "@/components/ui";
import { MaterialPicker, type MaterialOption } from "@/components/material-picker";
import { MaterialShopFields } from "@/components/material-shop";
import { api } from "@/lib/api";
import { type I18n } from "@/lib/i18n";

/**
 * Line `n` of the kit being edited. The editor keeps the kit and the typed prices; the line changes
 * them through the setters and helpers it is given.
 */
export function KitLine({
  i,
  n,
  kit,
  prices,
  options,
  only,
  self,
  busy,
  pictures,
  t,
  setKit,
  setPrices,
  item,
  picked,
  price,
}: {
  i: KitItem;
  n: number;
  kit: KitInput;
  prices: string[];
  options: MaterialOption[];
  only: boolean;
  self: boolean;
  busy: boolean;
  pictures: ReturnType<typeof api.materialPictures>;
  t: I18n["t"];
  setKit: Dispatch<SetStateAction<KitInput>>;
  setPrices: Dispatch<SetStateAction<string[]>>;
  item: (n: number, patch: Partial<KitItem>) => void;
  picked: (n: number, o: MaterialOption) => void;
  price: (n: number, cents: number | null) => void;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end">
        <Field label={t("creative.kits.item")}>
          <MaterialPicker
            value={i.name}
            options={options}
            only={only}
            currency={kit.currency}
            required
            disabled={busy}
            onChange={(name) => item(n, { name })}
            onPick={(o) => picked(n, o)}
          />
        </Field>
        <Field label={t("creative.kits.perPerson")}>
          <Input
            type="number"
            required
            min={0.001}
            step="any"
            value={i.quantity}
            onChange={(e) => item(n, { quantity: Number(e.target.value) })}
            disabled={busy}
          />
        </Field>
        <Field label={t("creative.kits.unit")}>
          <Input maxLength={40} value={i.unit} onChange={(e) => item(n, { unit: e.target.value })} disabled={busy} />
        </Field>
        <Field label={t(self ? "creative.kits.referencePrice" : "creative.kits.price")}>
          <Input
            inputMode="decimal"
            value={prices[n] ?? ""}
            onChange={(e) => setPrices((p) => p.map((x, m) => (m === n ? e.target.value : x)))}
            disabled={busy}
          />
        </Field>
        <Button
          type="button"
          variant="ghost"
          disabled={busy || kit.items.length === 1}
          onClick={() => {
            setKit((k) => ({ ...k, items: k.items.filter((_, m) => m !== n) }));
            setPrices((p) => p.filter((_, m) => m !== n));
          }}
        >
          {t("creative.kits.removeItem")}
        </Button>
      </div>
      <Field label={t("creative.kits.note")}>
        <Input maxLength={500} value={i.note} onChange={(e) => item(n, { note: e.target.value })} disabled={busy} />
      </Field>
      <details open={self || !!i.link || !!i.picture} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/50">
        <summary className="cursor-pointer text-sm font-medium">{t("creative.catalog.shopAndPicture")}</summary>
        <div className="pt-2">
          <MaterialShopFields
            link={i.link}
            picture={i.picture}
            busy={busy}
            change={(patch) => item(n, patch)}
            upload={pictures.upload}
            lookup={pictures.fromLink}
            found={(f) => {
              if (!i.name.trim() && f.title && !only) item(n, { name: f.title });
              price(n, f.priceCents);
            }}
          />
        </div>
      </details>
    </div>
  );
}
