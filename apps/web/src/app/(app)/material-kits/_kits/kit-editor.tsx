"use client";

/** The kit editor in the large window; a part of its own as it keeps the kit and the typed prices while editing. */

import { useState } from "react";
import { kitDeliveries, kitTotalCents, materialKey, type KitInput, type KitItem } from "@academy/contracts";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { type MaterialOption } from "@/components/material-picker";
import { money } from "@/components/creative/money";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { amount, blankItem, cents } from "./common";
import { KitLine } from "./kit-line";

/**
 * Fills a kit: a package the trainer sends, or a list participants get themselves (ADR 0199).
 * Things come from the organisation's material catalog (ADR 0194), or from the standard list while
 * it keeps none; picking one brings its unit, price, shop and picture along. With free input off,
 * a line holds only things from the catalog.
 */
export function KitEditor({
  token,
  value,
  options,
  only,
  busy,
  save,
  cancel,
}: {
  token: string;
  value: KitInput;
  options: MaterialOption[];
  only: boolean;
  busy: boolean;
  save: (v: KitInput) => Promise<void>;
  cancel: () => void;
}) {
  const { t, locale } = useI18n();
  const [kit, setKit] = useState<KitInput>(value);
  const [prices, setPrices] = useState(value.items.map((i) => amount(i.unitPriceCents))),
    [shipping, setShipping] = useState(amount(value.shippingCents));
  const item = (n: number, patch: Partial<KitItem>) =>
    setKit((k) => ({ ...k, items: k.items.map((i, m) => (m === n ? { ...i, ...patch } : i)) }));
  const price = (n: number, cents: number | null) => {
    if (cents !== null) setPrices((p) => p.map((x, m) => (m === n && !x.trim() ? amount(cents) : x)));
  };
  /** A thing from the list brings its details where the line has none yet. */
  const picked = (n: number, o: MaterialOption) => {
    const line = kit.items[n]!;
    item(n, {
      name: o.name,
      unit: line.unit.trim() || o.unit,
      link: line.link ?? o.link,
      picture: line.picture ?? o.picture,
    });
    price(n, o.unitPriceCents);
  };
  const self = kit.delivery === "self";
  const current: KitInput = {
    ...kit,
    items: kit.items.map((i, n) => ({ ...i, unitPriceCents: cents(prices[n] ?? "") })),
    shippingCents: self ? null : cents(shipping),
  };
  const total = kitTotalCents(current);
  const known = new Set(options.map((o) => materialKey(o.name)));
  const pictures = api.materialPictures(token);
  return (
    <div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save(current);
        }}
      >
        <Field label={t("creative.kits.name")}>
          <Input
            required
            maxLength={200}
            value={kit.title}
            onChange={(e) => setKit((k) => ({ ...k, title: e.target.value }))}
            disabled={busy}
          />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t("creative.kits.deliveryTitle")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {kitDeliveries.map((d) => (
              <label
                key={d}
                className={`flex cursor-pointer gap-2 rounded-xl border p-3 text-sm ${kit.delivery === d ? "border-brand-500 bg-brand-50 dark:bg-slate-800" : "border-slate-200 dark:border-slate-700"}`}
              >
                <input
                  type="radio"
                  name="delivery"
                  checked={kit.delivery === d}
                  disabled={busy}
                  onChange={() => setKit((k) => ({ ...k, delivery: d }))}
                />
                <span>
                  <span className="block font-medium">{t(`creative.kits.delivery.${d}`)}</span>
                  <span className="block text-xs text-slate-500">{t(`creative.kits.deliveryHint.${d}`)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t("creative.kits.items")}</legend>
          <p className="text-xs text-slate-500">
            {t(only ? "creative.catalog.editorOnly" : "creative.catalog.editorHint")}
          </p>
          {kit.items.map((i, n) => (
            <KitLine
              key={n}
              i={i}
              n={n}
              kit={kit}
              prices={prices}
              options={options}
              only={only}
              self={self}
              busy={busy}
              pictures={pictures}
              t={t}
              setKit={setKit}
              setPrices={setPrices}
              item={item}
              picked={picked}
              price={price}
            />
          ))}
          <Button
            type="button"
            variant="secondary"
            disabled={busy || kit.items.length >= 200}
            onClick={() => {
              setKit((k) => ({ ...k, items: [...k.items, blankItem()] }));
              setPrices((p) => [...p, ""]);
            }}
          >
            {t("creative.kits.addItem")}
          </Button>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          {!self && (
            <Field label={t("creative.kits.shipping")}>
              <Input
                inputMode="decimal"
                value={shipping}
                onChange={(e) => setShipping(e.target.value)}
                disabled={busy}
              />
            </Field>
          )}
          <Field label={t("creative.kits.currency")}>
            <Select
              value={kit.currency}
              onChange={(e) => setKit((k) => ({ ...k, currency: e.target.value as KitInput["currency"] }))}
              disabled={busy}
            >
              {(["eur", "chf", "usd", "gbp"] as const).map((c) => (
                <option key={c} value={c}>
                  {c.toUpperCase()}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t("creative.kits.instructions")}>
          <Textarea
            maxLength={20000}
            value={kit.instructions}
            onChange={(e) => setKit((k) => ({ ...k, instructions: e.target.value }))}
            disabled={busy}
          />
        </Field>
        <p className="text-sm font-medium">
          {total === null
            ? t("creative.kits.noPrices")
            : t(self ? "creative.kits.selfCost" : "creative.kits.costPerPerson", {
                amount: money(total, kit.currency, locale),
              })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={
              busy ||
              !kit.title.trim() ||
              current.items.some(
                (i) =>
                  !i.name.trim() ||
                  (only && !known.has(materialKey(i.name))) ||
                  !(i.quantity > 0) ||
                  (i.unitPriceCents !== null && !Number.isFinite(i.unitPriceCents)),
              )
            }
          >
            {t("creative.save")}
          </Button>
          <Button type="button" variant="ghost" onClick={cancel}>
            {t("creative.kits.cancel")}
          </Button>
        </div>
      </form>
    </div>
  );
}
