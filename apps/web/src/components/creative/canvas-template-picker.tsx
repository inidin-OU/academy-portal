"use client";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { TEMPLATES, type Template, type Who } from "./canvas-templates";

/** Choosing a template for the canvas (ADR 0117): recommended ones first, filtered by who uses them. */
export function TemplatePicker({ choose, close }: { choose: (tpl: Template) => void; close: () => void }) {
  const { t, locale } = useI18n();
  const [who, setWho] = useState<Who | null>(null);
  const shown = TEMPLATES.filter((tpl) => !who || tpl.who.includes(who)).sort(
    (a, b) => Number(b.star) - Number(a.star),
  );
  const chip = (value: Who | null, label: string) => (
    <button
      key={label}
      type="button"
      aria-pressed={who === value}
      onClick={() => setWho(value)}
      className={`rounded-full border px-3 py-0.5 text-xs ${who === value ? "border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200" : "border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300"}`}
    >
      {label}
    </button>
  );
  return (
    <div
      role="dialog"
      aria-label={t("creative.canvasPreview.templates")}
      className="absolute inset-4 z-50 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-950"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") close();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-2 font-semibold">{t("creative.canvasPreview.templates")}</h3>
        {chip(null, t("creative.canvasPreview.forAll"))}
        {chip("T", t("creative.canvasPreview.forWho.T"))}
        {chip("M", t("creative.canvasPreview.forWho.M"))}
        {chip("S", t("creative.canvasPreview.forWho.S"))}
        <span className="flex-1" />
        <button type="button" className="text-sm text-slate-500 underline" onClick={close}>
          {t("creative.canvasPreview.cancel")}
        </button>
      </div>
      <p className="text-xs text-slate-500">{t("creative.canvasPreview.templatesHint")}</p>
      <ul className="thin-scroll grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] content-start gap-3 overflow-y-auto">
        {shown.map((tpl) => (
          <li key={tpl.id}>
            <button
              type="button"
              onClick={() => choose(tpl)}
              className="flex h-full w-full flex-col gap-1 rounded-xl border border-slate-200 p-3 text-left hover:border-teal-500 dark:border-slate-700"
            >
              <span className="font-medium">
                {tpl.star && (
                  <span className="mr-1 text-amber-500" title={t("creative.canvasPreview.recommended")}>
                    ★
                  </span>
                )}
                {tpl.name[locale]}
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-300">{tpl.about[locale]}</span>
              <span className="mt-auto flex flex-wrap gap-1 pt-1">
                {tpl.who.map((w) => (
                  <span
                    key={w}
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {t(`creative.canvasPreview.forWho.${w}`)}
                  </span>
                ))}
              </span>
              <span className="text-[11px] text-slate-500">{tpl.steps.map((s) => s.h[locale]).join(" → ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
