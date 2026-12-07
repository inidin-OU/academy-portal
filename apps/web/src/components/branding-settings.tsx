"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BrandColor, SaveBranding, SurfaceColor, type BrandingView, type PortalBrand } from "@academy/contracts";
import { api, apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { brandStyle } from "@/lib/portal";
import { Button, Card, Field, Input, Textarea, ErrorText, Badge } from "./ui";

type Draft = SaveBranding & Pick<PortalBrand, "accentColor" | "navColor" | "headerColor">;
type Colour = "primaryColor" | "accentColor" | "navColor" | "headerColor";
type ColourLabel = "color" | "accent" | "nav" | "header";
/** The platform's own colours (globals.css), shown while an organisation keeps them. */
const PLATFORM: Record<Colour, string> = {
  primaryColor: "#1a3865",
  accentColor: "#1fb5b0",
  navColor: "#ffffff",
  headerColor: "#ffffff",
};
const COLOURS: { key: Colour; label: ColourLabel; optional: boolean }[] = [
  { key: "primaryColor", label: "color", optional: false },
  { key: "accentColor", label: "accent", optional: true },
  { key: "navColor", label: "nav", optional: true },
  { key: "headerColor", label: "header", optional: true },
];
const draftOf = (b: PortalBrand): Draft => ({
  enabled: b.enabled,
  title: b.title,
  primaryColor: b.primaryColor,
  accentColor: b.accentColor,
  navColor: b.navColor,
  headerColor: b.headerColor,
  welcome: b.welcome,
  emailFooter: b.emailFooter,
});
const HEX = /^#[0-9a-fA-F]{6}$/;

/** One colour: a picker, its hex value, and, for the optional ones, the way back to the platform's. */
function ColourField({
  value,
  colour,
  label,
  optional,
  onChange,
}: {
  value: string | null;
  colour: Colour;
  label: ColourLabel;
  optional: boolean;
  onChange: (v: string | null) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  const shown = value && HEX.test(value) ? value.toLowerCase() : PLATFORM[colour];
  const problem = !value
    ? null
    : !HEX.test(value)
      ? t("branding.hexInvalid")
      : colour === "primaryColor" && !BrandColor.safeParse(value).success
        ? t("branding.primaryInvalid")
        : (colour === "navColor" || colour === "headerColor") && !SurfaceColor.safeParse(value).success
          ? t("branding.surfaceInvalid")
          : null;
  const id = "brand-" + colour;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {t(`branding.${label}`)}
      </label>
      <p className="text-xs text-slate-500">{t(`branding.${label}Hint`)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="color"
          aria-label={t(`branding.${label}`)}
          value={shown}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
        />
        <div className="w-36">
          <Input
            id={id}
            aria-label={t("branding.hex")}
            value={text}
            placeholder={optional ? t("branding.usesPlatform") : PLATFORM[colour]}
            maxLength={7}
            className="font-mono"
            aria-invalid={Boolean(problem)}
            onChange={(e) => {
              setText(e.target.value);
              onChange(e.target.value.trim() || (optional ? null : e.target.value));
            }}
          />
        </div>
        {optional && value && (
          <Button type="button" variant="secondary" onClick={() => onChange(null)}>
            {t("branding.platformColour")}
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-xs text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}

/** A small likeness of the portal in the draft's look: menu, header, a heading, an action and progress. */
function Preview({ draft, logoUrl }: { draft: Draft; logoUrl: string | null }) {
  const { t } = useI18n();
  const style = brandStyle({ ...draft, enabled: true } as PortalBrand);
  return (
    <div
      style={style}
      className="portal-look overflow-hidden rounded-xl border border-slate-200 bg-white text-sm"
      aria-hidden
    >
      <div className="flex min-h-56">
        <div className="hidden w-44 shrink-0 space-y-1 border-r border-(--nav-border) bg-(--nav-bg) p-3 sm:block">
          <div className="flex items-center gap-2 pb-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logoUrl && <img src={apiUrl(logoUrl)} alt="" className="h-7 max-w-24 object-contain" />}
            <strong className="truncate text-(--nav-strong)">{draft.title}</strong>
          </div>
          <p className="rounded-lg bg-(--nav-on) px-2.5 py-1.5 font-semibold text-(--nav-strong)">
            {t("branding.previewItems.home")}
          </p>
          <p className="rounded-lg px-2.5 py-1.5 text-(--nav-muted)">{t("branding.previewItems.learning")}</p>
          <p className="rounded-lg px-2.5 py-1.5 text-(--nav-muted)">{t("branding.previewItems.calendar")}</p>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex h-11 items-center gap-2 border-b border-(--head-border) bg-(--head-bg) px-3 text-(--head-fg)">
            <span className="text-xs text-(--head-muted)">{draft.title}</span>
            <span className="ml-auto size-6 rounded-full bg-(--head-hover)" />
          </div>
          <div className="space-y-3 p-4">
            <p className="text-base font-semibold text-brand-600">{t("branding.previewHeading")}</p>
            {draft.welcome && <p className="whitespace-pre-wrap text-slate-600">{draft.welcome}</p>}
            <div>
              <p className="mb-1 text-xs text-slate-500">{t("branding.previewProgress")}</p>
              <div className="h-2 rounded-full bg-teal-50">
                <div className="h-2 w-3/5 rounded-full bg-teal-500" />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-block rounded-lg bg-linear-to-br from-brand-600 to-brand-500 px-4 py-2 text-white">
                {t("branding.exampleAction")}
              </span>
              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-700">
                {t("branding.previewItems.learning")}
              </span>
              <span className="text-brand-600 underline">{t("branding.previewLink")}</span>
            </div>
            {draft.emailFooter && <p className="whitespace-pre-wrap text-xs text-slate-500">{draft.emailFooter}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Admin → Organisation → Portal design (ADR 0403): whether the organisation's people see its own look,
 * its portal logo, four colours with a preview, the welcome text and email footer. Its own domain is
 * a part of its own (components/organisation/own-domain.tsx).
 */
export function BrandingSettings({ token }: { token: string }) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [view, setView] = useState<BrandingView | null>(null),
    [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [saved, setSaved] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const load = (v: BrandingView) => {
    setView(v);
    setDraft(draftOf(v.branding));
  };
  useEffect(() => {
    let live = true;
    api.portal.get(token).then(
      (v) => {
        if (live) load(v);
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [token, errorText]);
  // `keepDraft`: a logo change leaves colours and texts not saved yet as they are.
  const act = async (fn: () => Promise<BrandingView>, message = t("branding.saved"), keepDraft = false) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const v = await fn();
      if (keepDraft) setView(v);
      else load(v);
      setSaved(message);
      window.dispatchEvent(new Event("academy-branding"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (!view || !draft)
    return (
      <Card>
        <ErrorText error={error} />
        {t("common.loading")}
      </Card>
    );
  const set = (p: Partial<Draft>) => {
    setDraft({ ...draft, ...p });
    setSaved(null);
  };
  const valid = SaveBranding.safeParse(draft).success;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) void act(() => api.portal.save(token, draft));
  };
  const pickLogo = (file: File | undefined) => {
    if (file) void act(() => api.portal.uploadLogo(token, file), t("branding.logoSaved"), true);
  };
  const b = view.branding;
  const source = b.portalLogoUrl ? "own" : b.logoUrl ? "page" : "none";
  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{t("branding.title")}</h2>
          <p className="text-sm text-slate-500">{t("branding.hint")}</p>
        </div>
        <Badge tone={b.enabled ? "green" : "slate"}>{b.enabled ? t("branding.stateOn") : t("branding.stateOff")}</Badge>
      </div>
      <ErrorText error={error} />
      {saved && (
        <p role="status" className="text-sm text-green-700">
          {saved}
        </p>
      )}
      <section className="space-y-3 rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold">{t("branding.logoTitle")}</h3>
        <p className="text-sm text-slate-500">{t("branding.logoHint")}</p>
        <div className="flex flex-wrap items-center gap-4">
          {b.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={apiUrl(b.logoUrl)}
              alt=""
              className="h-12 max-w-48 rounded-lg border border-slate-200 bg-white object-contain p-1.5"
            />
          )}
          <p className="text-sm">{t(`branding.logoSource.${source}`)}</p>
        </div>
        <input
          ref={logoInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            pickLogo(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => logoInput.current?.click()}>
            {busy
              ? t("branding.logoUploading")
              : b.portalLogoUrl
                ? t("branding.logoReplace")
                : t("branding.logoUpload")}
          </Button>
          {b.portalLogoUrl && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void act(() => api.portal.removeLogo(token), t("branding.logoRemoved"), true)}
            >
              {t("branding.logoRemove")}
            </Button>
          )}
        </div>
      </section>
      <form onSubmit={submit} className="space-y-5">
        <div className="space-y-1">
          <label className="flex gap-2 text-sm font-medium">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            {t("branding.enabled")}
          </label>
          <p className="pl-6 text-xs text-slate-500">{t("branding.enabledHint")}</p>
        </div>
        <Field label={t("branding.name")}>
          <Input value={draft.title} maxLength={80} required onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <section className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">{t("branding.colours")}</h3>
              <p className="text-xs text-slate-500">{t("branding.coloursHint")}</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                set({ primaryColor: PLATFORM.primaryColor, accentColor: null, navColor: null, headerColor: null })
              }
            >
              {t("branding.resetColours")}
            </Button>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            {COLOURS.map((c) => (
              <ColourField
                key={c.key}
                colour={c.key}
                label={c.label}
                optional={c.optional}
                value={draft[c.key] ?? null}
                onChange={(v) => set({ [c.key]: v === null ? (c.optional ? null : PLATFORM[c.key]) : v })}
              />
            ))}
          </div>
        </section>
        <div className="space-y-2">
          <p className="text-xs text-slate-500">{t("branding.preview")}</p>
          {valid && <Preview draft={draft} logoUrl={b.logoUrl} />}
        </div>
        <Field label={t("branding.welcome")}>
          <Textarea value={draft.welcome} maxLength={500} onChange={(e) => set({ welcome: e.target.value })} />
        </Field>
        <Field label={t("branding.emailFooter")}>
          <Textarea value={draft.emailFooter} maxLength={500} onChange={(e) => set({ emailFooter: e.target.value })} />
        </Field>
        <p className="text-xs text-slate-500">{t("branding.mailHint")}</p>
        <Button type="submit" disabled={busy || !valid}>
          {t("common.save")}
        </Button>
      </form>
    </Card>
  );
}
