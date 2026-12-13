"use client";
// The design builder: an organisation's own design, its slides and its course pages, with live previews.

import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  pageOf,
  type DesignMaster,
  type PageStyle,
  type SlideDesign,
  type SlideDesignChoices,
} from "@academy/contracts";
import { DesignPreview } from "@/components/presentations/design-preview";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { usePortal } from "@/lib/portal";
import { PageStyleEditor, usePageProblems } from "./page-style-editor";

/** Every colour a design uses, the most used first. */
function paletteOf(d: SlideDesign): string[] {
  const count = new Map<string, number>();
  const add = (c: string | null | undefined) => c && count.set(c.toLowerCase(), (count.get(c.toLowerCase()) ?? 0) + 1);
  add(d.accent);
  for (const m of [d.title, d.content]) {
    [m.fill, m.heading, m.text].forEach(add);
    for (const s of m.shapes) {
      if (s.type === "rect") add(s.fill);
      else if (s.type === "ellipse") {
        add(s.fill);
        add(s.stroke);
      } else if (s.type === "logo") add(s.plate);
      else add(s.color);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/** The design with one colour replaced wherever it is used. */
function recolour(d: SlideDesign, from: string, to: string): SlideDesign {
  const c = (x: string) => (x.toLowerCase() === from ? to : x);
  const maybe = (x: string | null) => (x === null ? null : c(x));
  const master = (m: DesignMaster): DesignMaster => ({
    ...m,
    fill: c(m.fill),
    heading: c(m.heading),
    text: c(m.text),
    shapes: m.shapes.map((s) =>
      s.type === "rect"
        ? { ...s, fill: c(s.fill) }
        : s.type === "ellipse"
          ? { ...s, fill: maybe(s.fill), stroke: maybe(s.stroke) }
          : s.type === "logo"
            ? { ...s, plate: maybe(s.plate) }
            : { ...s, color: c(s.color) },
    ),
  });
  // The page part's colours follow too, where they are the same colour (ADR 0590).
  const page =
    d.page &&
    (Object.fromEntries(
      Object.entries(d.page).map(([k, v]) => [k, typeof v === "string" && v.startsWith("#") ? c(v) : v]),
    ) as PageStyle);
  return { ...d, accent: c(d.accent), title: master(d.title), content: master(d.content), ...(page ? { page } : {}) };
}

/**
 * Builds or changes one of the organisation's own designs: its name, its colours (each one the
 * design uses, changed wherever it is used), its logo and footer, with the title and a content
 * slide drawn as they will look. `id`: the design changed; none makes a new one.
 */
export function DesignBuilder({
  start,
  id,
  onSaved,
  onCancel,
}: {
  start: SlideDesign;
  id?: string;
  onSaved: (c: SlideDesignChoices) => void;
  onCancel: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  // The page part is always there while building: the design's own, or the one derived from its slides.
  const [design, setDesign] = useState<SlideDesign>(() => ({ ...start, page: pageOf(start) }));
  /** Slides or the course's lesson pages (ADR 0590). */
  const [part, setPart] = useState<"slides" | "pages">("slides");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  // The colours as the design started, each with what it is now (so a colour can be changed more than once).
  const [colours, setColours] = useState(() =>
    paletteOf(start)
      .slice(0, 12)
      .map((c) => ({ was: c, now: c })),
  );
  const problems = usePageProblems(design.page!);
  const { brand } = usePortal();
  const sample = useMemo(() => design.name || t("studio.presentations.designs.builder.sample"), [design.name, t]);

  if (!session) return null;
  const token = session.token;

  function changeColour(n: number, to: string) {
    const at = colours[n]!;
    setDesign((d) => recolour(d, at.now.toLowerCase(), to));
    setColours((cs) => cs.map((c, i) => (i === n ? { ...c, now: to } : c)));
  }

  /**
   * The organisation's own colours (its portal branding) into the design (ADR 0599): its main colour for the design's
   * most used one, its accent for the design's accent, on slides and course pages alike. The contrast check still
   * holds the design back until every text reads well.
   */
  function takeBrand() {
    if (!brand?.enabled) return;
    const main = colours.findIndex((c) => c.now.toLowerCase() !== "#ffffff");
    if (main >= 0) changeColour(main, brand.primaryColor);
    const accent = brand.accentColor;
    if (accent) {
      const at = colours.findIndex((c, n) => n !== main && c.now.toLowerCase() === design.accent.toLowerCase());
      if (at >= 0) changeColour(at, accent);
    }
    setDesign((d) => ({
      ...d,
      ...(accent ? { accent } : {}),
      page: { ...pageOf(d), primary: brand.primaryColor, ...(accent ? { accent } : {}) },
    }));
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { logo } = await api.uploadSlideDesignLogo(token, file);
      setDesign((d) => ({ ...d, logo }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(
        id
          ? await api.saveSlideDesign(token, id, { design })
          : (await api.createSlideDesign(token, { design })).choices,
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const ownLogo = design.logo && design.logo !== "academy" ? design.logo : null;
  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        <h3 className="font-semibold">
          {t(id ? "studio.presentations.designs.builder.editTitle" : "studio.presentations.designs.builder.newTitle")}
        </h3>
        <div
          role="tablist"
          aria-label={t("courseDesign.builder.parts")}
          className="flex gap-1 border-b border-slate-200"
        >
          {(["slides", "pages"] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={part === p}
              onClick={() => setPart(p)}
              className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${part === p ? "border-teal-500 font-medium" : "border-transparent text-slate-500 hover:text-slate-800"}`}
            >
              {t(`courseDesign.builder.part.${p}`)}
            </button>
          ))}
        </div>
        {part === "pages" && (
          <PageStyleEditor
            page={design.page!}
            sample={sample}
            onChange={(page) => setDesign((d) => ({ ...d, page }))}
          />
        )}
        <div className={`grid gap-4 lg:grid-cols-2 ${part === "slides" ? "" : "hidden"}`}>
          <div className="space-y-4">
            <Field label={t("studio.presentations.designs.builder.name")}>
              <Input
                required
                maxLength={100}
                value={design.name}
                onChange={(e) => setDesign((d) => ({ ...d, name: e.target.value }))}
              />
            </Field>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {t("studio.presentations.designs.builder.colours")}
              </legend>
              <p className="text-xs text-slate-500">{t("studio.presentations.designs.builder.coloursHint")}</p>
              {brand?.enabled && (
                <Button type="button" variant="secondary" className="px-3 py-1.5 text-xs" onClick={takeBrand}>
                  {t("courseDesign.builder.takeBrand")}
                </Button>
              )}
              <div className="flex flex-wrap gap-2">
                {colours.map((c, n) => (
                  <input
                    key={c.was}
                    type="color"
                    aria-label={t("studio.presentations.designs.builder.colour", { n: n + 1 })}
                    value={c.now}
                    onChange={(e) => changeColour(n, e.target.value)}
                    className="h-9 w-11 cursor-pointer rounded-lg border border-slate-300"
                  />
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-2 text-sm">
              <legend className="font-medium text-slate-700 dark:text-slate-300">
                {t("studio.presentations.designs.builder.logo")}
              </legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="logo"
                  className="accent-brand-600"
                  checked={design.logo === "academy"}
                  onChange={() => setDesign((d) => ({ ...d, logo: "academy" }))}
                />
                {t("studio.presentations.designs.builder.logoAcademy")}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="logo"
                  className="accent-brand-600"
                  checked={!!ownLogo}
                  disabled={!ownLogo}
                  readOnly
                />
                {t("studio.presentations.designs.builder.logoOwn")}
                {ownLogo && (
                  <img src={apiUrl(ownLogo)} alt="" className="h-6 w-auto rounded border border-slate-200 bg-white" />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  disabled={busy}
                  onClick={() => logoInput.current?.click()}
                >
                  {t("studio.presentations.designs.builder.logoUpload")}
                </Button>
              </label>
              <input
                ref={logoInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  void uploadLogo(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="logo"
                  className="accent-brand-600"
                  checked={design.logo === null}
                  onChange={() => setDesign((d) => ({ ...d, logo: null }))}
                />
                {t("studio.presentations.designs.builder.logoNone")}
              </label>
              <p className="text-xs text-slate-500">{t("studio.presentations.designs.builder.logoHint")}</p>
            </fieldset>
            <Field
              label={t("studio.presentations.designs.builder.footer")}
              hint={t("studio.presentations.designs.builder.footerHint")}
            >
              <Input
                maxLength={200}
                value={design.footer}
                onChange={(e) => setDesign((d) => ({ ...d, footer: e.target.value }))}
              />
            </Field>
          </div>
          <div className="space-y-3">
            <p className="text-xs font-medium text-slate-500">{t("studio.presentations.designs.builder.titleSlide")}</p>
            <DesignPreview design={design} title={sample} />
            <p className="text-xs font-medium text-slate-500">
              {t("studio.presentations.designs.builder.contentSlide")}
            </p>
            <DesignPreview design={design} role="content" title={sample} />
          </div>
        </div>
        <ErrorText error={error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || !design.name.trim() || problems.length > 0}>
            {t("studio.presentations.designs.builder.save")}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
