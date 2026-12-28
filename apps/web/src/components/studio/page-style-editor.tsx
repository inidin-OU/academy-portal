"use client";
/**
 * The page part of an organisation's own design (ADR 0590): the colours, fonts, corners, cards, what is behind the
 * room, the title band, quiz answers and code blocks of a course's lesson pages, with a lesson page drawn as it
 * will look and the colours that don't read named, so nothing is saved that a learner can't read.
 */
import { useRef, useState } from "react";
import { pagePatterns, pageFonts, pageProblems, type PageStyle } from "@academy/contracts";
import { CoursePagePreview } from "@/components/course-look";
import { Button, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const COLOURS = ["ground", "surface", "text", "heading", "line", "primary", "accent"] as const;
const K = "courseDesign.builder";

/** What a page part fails, in the person's language (empty: every text reads). */
export function usePageProblems(page: PageStyle): string[] {
  const { t } = useI18n();
  return pageProblems(page).map((p) => t(`${K}.contrast.${p.code}` as MessageKey));
}

/** A choice among a few named options, as a select. */
function Choice<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly V[];
  onChange: (v: V) => void;
}) {
  const { t } = useI18n();
  return (
    <Field label={label}>
      <Select value={value} onChange={(e) => onChange(e.target.value as V)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {t(`${K}.options.${o}` as MessageKey)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** The page part's fields and its preview. */
export function PageStyleEditor({
  page,
  onChange,
  sample,
}: {
  page: PageStyle;
  onChange: (p: PageStyle) => void;
  sample: string;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const problems = usePageProblems(page);
  const set = (patch: Partial<PageStyle>) => onChange({ ...page, ...patch });

  async function uploadPicture(file: File | undefined) {
    if (!file || !session) return;
    setBusy(true);
    setError(null);
    try {
      const { logo } = await api.uploadSlideDesignLogo(session.token, file);
      set({ backdrop: { kind: "picture", url: logo, veil: 0.82 } });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const b = page.backdrop;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <p className="text-xs text-slate-500">{t(`${K}.intro`)}</p>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">{t(`${K}.colours`)}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {COLOURS.map((c) => (
              <label key={c} className="space-y-1 text-xs text-slate-600">
                <span className="block">{t(`${K}.colour.${c}`)}</span>
                <input
                  type="color"
                  value={page[c]}
                  onChange={(e) => set({ [c]: e.target.value } as Partial<PageStyle>)}
                  className="h-9 w-full cursor-pointer rounded-lg border border-slate-300"
                />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice label={t(`${K}.font`)} value={page.font} options={pageFonts} onChange={(font) => set({ font })} />
          <Choice
            label={t(`${K}.headingFont`)}
            value={page.headingFont}
            options={pageFonts}
            onChange={(headingFont) => set({ headingFont })}
          />
          <Choice
            label={t(`${K}.corners`)}
            value={page.corners}
            options={["square", "soft", "round"] as const}
            onChange={(corners) => set({ corners })}
          />
          <Choice
            label={t(`${K}.cards`)}
            value={page.cards}
            options={["flat", "line", "shadow"] as const}
            onChange={(cards) => set({ cards })}
          />
          <Choice
            label={t(`${K}.answers`)}
            value={page.answers}
            options={["cards", "tiles", "list"] as const}
            onChange={(answers) => set({ answers })}
          />
          <Choice
            label={t(`${K}.code`)}
            value={page.code}
            options={["dark", "light"] as const}
            onChange={(code) => set({ code })}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-brand-600"
            checked={page.band}
            onChange={(e) => set({ band: e.target.checked })}
          />
          {t(`${K}.band`)}
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">{t(`${K}.backdrop`)}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice
              label={t(`${K}.backdropKind`)}
              value={b.kind}
              options={["plain", "pattern", "picture"] as const}
              onChange={(kind) =>
                kind === "picture"
                  ? pictureInput.current?.click()
                  : set({ backdrop: kind === "plain" ? { kind } : { kind, pattern: "circles" } })
              }
            />
            {b.kind === "pattern" && (
              <Choice
                label={t(`${K}.pattern`)}
                value={b.pattern}
                options={pagePatterns}
                onChange={(pattern) => set({ backdrop: { kind: "pattern", pattern } })}
              />
            )}
            {b.kind === "picture" && (
              <Field label={t(`${K}.veil`)} hint={t(`${K}.veilHint`)}>
                <input
                  type="range"
                  min={0.5}
                  max={0.95}
                  step={0.01}
                  value={b.veil}
                  onChange={(e) => set({ backdrop: { ...b, veil: Number(e.target.value) } })}
                  className="w-full accent-brand-600"
                />
              </Field>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            className="px-2 py-1 text-xs"
            disabled={busy}
            onClick={() => pictureInput.current?.click()}
          >
            {t(`${K}.pictureUpload`)}
          </Button>
          <input
            ref={pictureInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              void uploadPicture(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
      <div className="space-y-3">
        <p className="text-xs font-medium text-slate-500">{t(`${K}.preview`)}</p>
        <CoursePagePreview page={page} title={sample} />
        {problems.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 rounded-lg bg-amber-50 py-2 pr-3 pl-7 text-xs text-amber-800">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
