"use client";
import { useId, useMemo, useRef, useState } from "react";
import { materialCategories, materialKey, type MaterialCategory } from "@academy/contracts";
import { asControl, Input } from "@/components/ui";
import { money } from "@/components/creative/money";
import { MaterialThumb } from "@/components/material-shop";
import { useI18n } from "@/lib/i18n";

/** A thing the picker offers: from the organisation's catalog, or the standard list while it keeps none. */
export interface MaterialOption {
  name: string;
  unit: string;
  unitPriceCents: number | null;
  category: MaterialCategory;
  link: string | null;
  picture: string | null;
}

/**
 * The name field of a kit line (ADR 0199): typing filters the catalog, grouped by category, and
 * each thing shows its name first, then unit, price and picture. Picking one brings its details
 * along. With `only`, a name outside the list is marked and doesn't count as chosen.
 */
export const MaterialPicker = asControl(function MaterialPicker({
  id,
  value,
  options,
  only = false,
  currency,
  disabled,
  required,
  onChange,
  onPick,
  ...rest
}: {
  id?: string;
  value: string;
  options: MaterialOption[];
  only?: boolean;
  currency: string;
  disabled?: boolean;
  required?: boolean;
  onChange: (name: string) => void;
  onPick: (option: MaterialOption) => void;
  "aria-describedby"?: string;
}) {
  const { t, locale } = useI18n();
  const listId = useId();
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(0);
  const blur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exact = options.some((o) => materialKey(o.name) === materialKey(value));
  const shown = useMemo(() => {
    // A chosen thing shows the whole list again; otherwise every typed word must be in the name.
    const words = exact ? [] : value.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const hits = options.filter((o) => words.every((w) => o.name.toLocaleLowerCase().includes(w)));
    return materialCategories.flatMap((c) => hits.filter((o) => o.category === c));
  }, [options, value, exact]);
  const pick = (o: MaterialOption) => {
    onPick(o);
    setOpen(false);
  };
  const optionId = (n: number) => `${listId}-${n}`;
  const outside = only && value.trim() !== "" && !exact;
  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open && shown.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        aria-activedescendant={open && shown[active] ? optionId(active) : undefined}
        aria-invalid={outside || undefined}
        aria-describedby={rest["aria-describedby"]}
        required={required}
        maxLength={200}
        value={value}
        disabled={disabled}
        placeholder={only ? t("creative.catalog.pick") : t("creative.catalog.typeOrPick")}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          blur.current = setTimeout(() => setOpen(false), 120);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((n) => Math.min(n + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((n) => Math.max(n - 1, 0));
          } else if (e.key === "Enter" && open && shown[active]) {
            e.preventDefault();
            pick(shown[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {outside && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t("creative.catalog.notInCatalog")}</p>
      )}
      {open && shown.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-80 w-full min-w-[16rem] overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
          onMouseDown={() => {
            if (blur.current) clearTimeout(blur.current);
          }}
        >
          {shown.map((o, n) => {
            const heading = n === 0 || shown[n - 1]!.category !== o.category;
            return (
              <li key={`${o.category}:${o.name}`} role="presentation">
                {heading && (
                  <p
                    role="presentation"
                    className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400"
                  >
                    {t(`creative.catalog.categories.${o.category}`)}
                  </p>
                )}
                <div
                  id={optionId(n)}
                  role="option"
                  aria-selected={n === active}
                  onMouseEnter={() => setActive(n)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(o);
                  }}
                  className={`flex cursor-pointer items-center gap-3 px-3 py-1.5 ${n === active ? "bg-brand-50 dark:bg-slate-800" : ""}`}
                >
                  <MaterialThumb picture={o.picture} size="h-9 w-9" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {o.name}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {[o.unit, o.unitPriceCents !== null ? money(o.unitPriceCents, currency, locale) : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
