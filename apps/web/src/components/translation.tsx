"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Formality, LearningObject, TranslationLanguages, TranslationUsage } from "@academy/contracts";
import { Button, buttonClass, Card, ErrorText, Field, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { TabBar, useTab } from "@/components/tabs";

// Texts and documents in two tabs (no stacked page); both stay mounted, so a typed text survives.
const TRANSLATE_TABS = ["text", "documents"] as const;

const SMALL = "px-2.5 py-1 text-xs";
const FORMALITIES = ["default", "more", "less"] as const;

/** DeepL's target code for the interface language (EN → EN-GB, PT → PT-PT), if DeepL offers it. */
export function defaultTarget(languages: TranslationLanguages, locale: string): string {
  const codes = languages.target.map((l) => l.code);
  const base = locale.slice(0, 2).toUpperCase();
  return codes.find((c) => c === base) ?? codes.find((c) => c.startsWith(`${base}-`)) ?? codes[0] ?? "EN-GB";
}

/** The organisation's DeepL languages; null while loading, "off" when DeepL isn't connected. */
export function useTranslationLanguages(): TranslationLanguages | null | "off" {
  const { session } = useAuth();
  const [languages, setLanguages] = useState<TranslationLanguages | null | "off">(null);
  useEffect(() => {
    if (!session) return;
    api.translationStatus(session.token).then(
      ({ connected }) =>
        connected
          ? api.translationLanguages(session.token).then(setLanguages, () => setLanguages("off"))
          : setLanguages("off"),
      () => setLanguages("off"),
    );
  }, [session]);
  return languages;
}

/** Target language and formality pickers, shared by the translator and the lesson action. */
export function TargetPicker({
  languages,
  target,
  formality,
  onTarget,
  onFormality,
}: {
  languages: TranslationLanguages;
  target: string;
  formality: Formality;
  onTarget: (code: string) => void;
  onFormality: (f: Formality) => void;
}) {
  const { t } = useI18n();
  const supportsFormality = languages.target.find((l) => l.code === target)?.formality ?? false;
  return (
    <>
      <Field label={t("translate.target")}>
        <Select value={target} onChange={(e) => onTarget(e.target.value)}>
          {languages.target.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>
      {supportsFormality && (
        <Field label={t("translate.formality")}>
          <Select value={formality} onChange={(e) => onFormality(e.target.value as Formality)}>
            {FORMALITIES.map((f) => (
              <option key={f} value={f}>
                {t(`translate.formalities.${f}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </>
  );
}

/** Shown where translation is offered but DeepL isn't connected. */
function NotConnected() {
  const { session } = useAuth();
  const { t } = useI18n();
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">{t("translate.notConnectedTitle")}</h2>
      <p className="text-sm text-slate-500">{t("translate.notConnected")}</p>
      {session && can(session.user, "manageOrg") ? (
        <Link href="/admin/integrations" className={buttonClass("secondary")}>
          {t("translate.connect")}
        </Link>
      ) : (
        <p className="text-sm text-slate-500">{t("translate.askAdmin")}</p>
      )}
    </Card>
  );
}

/** Studio → Translate: any text into another language, on demand. */
export function Translator({ children }: { children?: ReactNode }) {
  const { session } = useAuth();
  const { t, locale, number } = useI18n();
  const errorText = useErrorText();
  const languages = useTranslationLanguages();
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [formality, setFormality] = useState<Formality>("default");
  const [markdown, setMarkdown] = useState(false);
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const [detected, setDetected] = useState<string | null>(null);
  const [usage, setUsage] = useState<TranslationUsage | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useTab(TRANSLATE_TABS);

  useEffect(() => {
    if (languages && languages !== "off" && !target) setTarget(defaultTarget(languages, locale));
  }, [languages, locale, target]);
  useEffect(() => {
    if (session && languages && languages !== "off") api.translationUsage(session.token).then(setUsage, () => {});
  }, [session, languages, result]);

  if (languages === null) return null;
  if (languages === "off") return <NotConnected />;

  async function translate(e: FormEvent) {
    e.preventDefault();
    if (!session || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.translateText(session.token, { text, target, source: source || null, formality, markdown });
      setResult(r.text);
      setDetected(r.detectedSource);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const detectedName = detected ? (languages.source.find((l) => l.code === detected)?.name ?? detected) : null;
  return (
    <div className="space-y-6">
      {children && (
        <TabBar
          tabs={TRANSLATE_TABS.map((id) => ({ id, label: t(`translate.tabs.${id}`) }))}
          value={tab}
          onChange={setTab}
        />
      )}
      <Card className="space-y-4" hidden={!!children && tab !== "text"}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">{t("translate.title")}</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("translate.intro")}</p>
          </div>
          {usage?.limit ? (
            <span className="text-xs text-slate-500">
              {t("translate.usage", { used: number(usage.characters ?? 0), limit: number(usage.limit) })}
            </span>
          ) : null}
        </div>
        <form onSubmit={translate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("translate.source")}>
              <Select value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">{t("translate.detect")}</option>
                {languages.source.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            <TargetPicker
              languages={languages}
              target={target}
              formality={formality}
              onTarget={setTarget}
              onFormality={setFormality}
            />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <Field label={t("translate.text")}>
              <Textarea rows={12} maxLength={50_000} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <Field
              label={detectedName ? t("translate.resultDetected", { language: detectedName }) : t("translate.result")}
            >
              <Textarea rows={12} readOnly value={result} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy || !text.trim() || !target}>
              {busy ? t("translate.busy") : t("translate.go")}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={markdown} onChange={(e) => setMarkdown(e.target.checked)} />
              {t("translate.markdown")}
            </label>
            {result && (
              <Button
                type="button"
                variant="ghost"
                className={SMALL}
                onClick={() =>
                  navigator.clipboard?.writeText(result).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  })
                }
              >
                {copied ? t("account.tokens.copied") : t("account.tokens.copy")}
              </Button>
            )}
            <span className="text-xs text-slate-500">{t("translate.count", { count: text.length })}</span>
          </div>
          <ErrorText error={error} />
        </form>
      </Card>
      {children && <div hidden={tab !== "documents"}>{children}</div>}
    </div>
  );
}

const TRANSLATABLE = new Set(["reading", "quiz", "lab", "video"]);

/** Course editor: translate one lesson, in place or as a copy. */
export function TranslateLessonBar({ item, onDone }: { item: LearningObject; onDone: () => void }) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const languages = useTranslationLanguages();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [formality, setFormality] = useState<Formality>("default");
  const [mode, setMode] = useState<"copy" | "replace">(item.type === "video" ? "replace" : "copy");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (languages && languages !== "off" && !target) setTarget(defaultTarget(languages, locale));
  }, [languages, locale, target]);

  if (!TRANSLATABLE.has(item.type) || !languages || languages === "off") return null;
  if (item.type === "video" && !(Array.isArray(item.content.checkpoints) && item.content.checkpoints.length))
    return null;

  async function translate() {
    if (!session) return;
    if (mode === "replace" && !(await askConfirm(t("translate.lesson.replaceConfirm")))) return;
    setBusy(true);
    setError(null);
    try {
      await api.translateLesson(session.token, item.id, { target, formality, mode });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button type="button" variant="ghost" className={SMALL} onClick={() => setOpen(true)}>
        {t("translate.lesson.open")}
      </Button>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <p className="text-sm font-medium">{t("translate.lesson.title")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TargetPicker
          languages={languages}
          target={target}
          formality={formality}
          onTarget={setTarget}
          onFormality={setFormality}
        />
        <Field label={t("translate.lesson.mode")}>
          <Select value={mode} onChange={(e) => setMode(e.target.value as "copy" | "replace")}>
            {item.type !== "video" && <option value="copy">{t("translate.lesson.copy")}</option>}
            <option value="replace">{t("translate.lesson.replace")}</option>
          </Select>
        </Field>
      </div>
      <p className="text-xs text-slate-500">{t("translate.lesson.hint")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          className={SMALL}
          disabled={busy || !target}
          onClick={() => void translate()}
        >
          {busy ? t("translate.busy") : t("translate.go")}
        </Button>
        <Button type="button" variant="ghost" className={SMALL} onClick={() => setOpen(false)}>
          {t("common.cancel")}
        </Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}
