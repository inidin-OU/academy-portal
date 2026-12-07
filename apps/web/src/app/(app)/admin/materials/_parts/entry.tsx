"use client";
/**
 * One entry of the organisation's material catalog: its row in the list and the form to add or change it. Its own
 * part so the catalog page keeps only the list state and the windows.
 */
import { useState } from "react";
import {
  materialCategories,
  type MaterialCategory,
  type MaterialEntry,
  type MaterialEntryInput,
} from "@academy/contracts";
import { Badge, Button, Field, Input, Select } from "@/components/ui";
import { MaterialShopFields, MaterialThumb } from "@/components/material-shop";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

const cents = (v: string) => (v.trim() === "" ? null : Math.round(Number(v.replace(",", ".")) * 100));
const amount = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));

/** An entry in the catalog list: picture, name, unit, price and note, with edit and archive buttons. */
export function EntryRow({
  entry,
  busy,
  edit,
  archive,
}: {
  entry: MaterialEntry;
  busy: boolean;
  edit: () => void;
  archive: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-3 text-sm">
        <MaterialThumb picture={entry.picture} size="h-10 w-10" />
        <div className="min-w-0">
          <span className="font-medium">{entry.name}</span>
          {entry.unit && <span className="text-slate-500"> · {entry.unit}</span>}
          {entry.unitPriceCents !== null && <span className="text-slate-500"> · {amount(entry.unitPriceCents)}</span>}
          {entry.archived && (
            <>
              {" "}
              <Badge>{t("creative.archived")}</Badge>
            </>
          )}
          {entry.note && <span className="block text-xs text-slate-500">{entry.note}</span>}
          {entry.link && (
            <a
              href={entry.link}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="block truncate text-xs text-brand-600"
            >
              {entry.link}
            </a>
          )}
        </div>
      </div>
      <div className="flex gap-2">
        {!entry.archived && (
          <Button variant="ghost" disabled={busy} onClick={edit}>
            {t("creative.kits.edit")}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={archive}>
          {t(entry.archived ? "creative.reopen" : "creative.archive")}
        </Button>
      </div>
    </div>
  );
}

/** The fields of a catalog entry; the price is typed in units and saved in cents. */
export function EntryForm({
  token,
  value,
  busy,
  save,
  cancel,
}: {
  token: string;
  value: MaterialEntryInput;
  busy: boolean;
  save: (v: MaterialEntryInput) => Promise<void>;
  cancel: () => void;
}) {
  const { t } = useI18n();
  const [entry, setEntry] = useState<MaterialEntryInput>({
      ...value,
      link: value.link ?? null,
      picture: value.picture ?? null,
    }),
    [price, setPrice] = useState(amount(value.unitPriceCents));
  const set = (patch: Partial<MaterialEntryInput>) => setEntry((e) => ({ ...e, ...patch }));
  const priceCents = cents(price);
  const pictures = api.materialPictures(token);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save({
          name: entry.name,
          unit: entry.unit,
          unitPriceCents: priceCents,
          note: entry.note,
          category: entry.category,
          link: entry.link,
          picture: entry.picture,
        });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1.5fr] sm:items-end">
        <Field label={t("creative.kits.item")}>
          <Input
            required
            maxLength={200}
            value={entry.name}
            onChange={(e) => set({ name: e.target.value })}
            disabled={busy}
          />
        </Field>
        <Field label={t("creative.kits.unit")}>
          <Input maxLength={40} value={entry.unit} onChange={(e) => set({ unit: e.target.value })} disabled={busy} />
        </Field>
        <Field label={t("creative.kits.price")}>
          <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} disabled={busy} />
        </Field>
        <Field label={t("creative.catalog.category")}>
          <Select
            value={entry.category}
            onChange={(e) => set({ category: e.target.value as MaterialCategory })}
            disabled={busy}
          >
            {materialCategories.map((c) => (
              <option key={c} value={c}>
                {t(`creative.catalog.categories.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t("creative.kits.note")}>
        <Input maxLength={500} value={entry.note} onChange={(e) => set({ note: e.target.value })} disabled={busy} />
      </Field>
      <MaterialShopFields
        link={entry.link}
        picture={entry.picture}
        busy={busy}
        change={set}
        upload={pictures.upload}
        lookup={pictures.fromLink}
        found={(f) => {
          if (!entry.name.trim() && f.title) set({ name: f.title });
          if (f.priceCents !== null && !price.trim()) setPrice(amount(f.priceCents));
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !entry.name.trim() || (priceCents !== null && !Number.isFinite(priceCents))}>
          {t("creative.save")}
        </Button>
        <Button type="button" variant="ghost" onClick={cancel}>
          {t("creative.kits.cancel")}
        </Button>
      </div>
    </form>
  );
}
