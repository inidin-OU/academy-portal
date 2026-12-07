"use client";

/** The form that records a person's consent to an own avatar or voice, with the avatars and voices it covers. */
import { useState, type FormEvent } from "react";
import {
  likenessProviders,
  type LikenessConsentView,
  type LikenessCovers,
  type LikenessKind,
  type LikenessProvider,
} from "@academy/contracts";
import { Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

interface ItemDraft {
  provider: LikenessProvider;
  kind: LikenessKind;
  externalId: string;
  label: string;
}

/** Mistral's saved voices and recordings of the media library are voices only (ADR 0315). */
const voiceOnly = (p: LikenessProvider) => p === "mistral" || p === "library";
const emptyItem = (kind: LikenessKind = "avatar"): ItemDraft => ({
  provider: "heygen",
  kind,
  externalId: "",
  label: "",
});

/** Records a new consent; empties itself after saving and hands the saved consent to `onSaved`. */
export function RecordForm({ token, onSaved }: { token: string; onSaved: (c: LikenessConsentView) => void }) {
  const { t, today } = useI18n();
  const errorText = useErrorText();
  const [subjectName, setSubjectName] = useState("");
  const [subjectEmail, setSubjectEmail] = useState("");
  const [covers, setCovers] = useState<LikenessCovers>("avatar");
  const [scope, setScope] = useState("");
  const [givenOn, setGivenOn] = useState(today());
  const [evidenceNote, setEvidenceNote] = useState("");
  const [items, setItems] = useState<ItemDraft[]>([emptyItem()]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const kinds: LikenessKind[] = covers === "both" ? ["avatar", "voice"] : [covers];
  const setItem = (i: number, patch: Partial<ItemDraft>) =>
    setItems((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { consent } = await api.recordLikenessConsent(token, {
        subjectName: subjectName.trim(),
        ...(subjectEmail.trim() ? { subjectEmail: subjectEmail.trim() } : {}),
        covers,
        scope: scope.trim(),
        givenOn,
        ...(evidenceNote.trim() ? { evidenceNote: evidenceNote.trim() } : {}),
        confirmed: true,
        items: items
          .filter((i) => i.externalId.trim())
          .map((i) => ({
            provider: i.provider,
            kind: voiceOnly(i.provider) ? "voice" : kinds.includes(i.kind) ? i.kind : kinds[0]!,
            externalId: i.externalId.trim(),
            label: i.label.trim(),
          })),
      });
      setSubjectName("");
      setSubjectEmail("");
      setScope("");
      setEvidenceNote("");
      setItems([emptyItem(kinds[0])]);
      setConfirmed(false);
      setNotice(t("likeness.saved"));
      onSaved(consent);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const ready =
    subjectName.trim().length >= 2 &&
    scope.trim().length >= 5 &&
    givenOn &&
    confirmed &&
    items.some((i) => i.externalId.trim());
  return (
    <form onSubmit={save} className="space-y-3" data-testid="likeness-record">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("likeness.subjectName")}>
          <Input
            required
            minLength={2}
            maxLength={200}
            value={subjectName}
            onChange={(e) => setSubjectName(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field label={t("likeness.subjectEmail")}>
          <Input
            type="email"
            maxLength={320}
            value={subjectEmail}
            onChange={(e) => setSubjectEmail(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field label={t("likeness.covers")}>
          <Select value={covers} onChange={(e) => setCovers(e.target.value as LikenessCovers)}>
            {(["avatar", "voice", "both"] as const).map((c) => (
              <option key={c} value={c}>
                {t(`likeness.coversOptions.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("likeness.givenOn")}>
          <Input type="date" required max={today()} value={givenOn} onChange={(e) => setGivenOn(e.target.value)} />
        </Field>
      </div>
      <Field label={t("likeness.scope")} hint={t("likeness.scopeHint")}>
        <Textarea
          required
          minLength={5}
          maxLength={2000}
          rows={2}
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        />
      </Field>
      <Field label={t("likeness.evidenceNote")} hint={t("likeness.evidenceHint")}>
        <Input maxLength={1000} value={evidenceNote} onChange={(e) => setEvidenceNote(e.target.value)} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("likeness.items")}</legend>
        <p className="text-xs text-slate-500">{t("likeness.itemsHint")}</p>
        {items.map((item, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[10rem_8rem_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
            <Field label={t("likeness.provider")}>
              <Select
                value={item.provider}
                onChange={(e) => setItem(i, { provider: e.target.value as LikenessProvider })}
              >
                {likenessProviders
                  .filter((p) => !voiceOnly(p) || kinds.includes("voice"))
                  .map((p) => (
                    <option key={p} value={p}>
                      {t(`likeness.providers.${p}`)}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label={t("likeness.kind")}>
              <Select
                value={voiceOnly(item.provider) ? "voice" : kinds.includes(item.kind) ? item.kind : kinds[0]}
                onChange={(e) => setItem(i, { kind: e.target.value as LikenessKind })}
              >
                {(voiceOnly(item.provider) ? (["voice"] as LikenessKind[]) : kinds).map((k) => (
                  <option key={k} value={k}>
                    {t(`likeness.kinds.${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("likeness.externalId")}>
              <Input
                maxLength={200}
                spellCheck={false}
                value={item.externalId}
                onChange={(e) => setItem(i, { externalId: e.target.value })}
              />
            </Field>
            <Field label={t("likeness.label")}>
              <Input maxLength={200} value={item.label} onChange={(e) => setItem(i, { label: e.target.value })} />
            </Field>
            <Button
              type="button"
              variant="ghost"
              className="px-2 py-1 text-xs"
              disabled={items.length === 1}
              onClick={() => setItems((all) => all.filter((_, j) => j !== i))}
            >
              {t("likeness.removeItem")}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          className="px-2 py-1 text-xs"
          disabled={items.length >= 20}
          onClick={() => setItems((all) => [...all, emptyItem(kinds[0])])}
        >
          {t("likeness.addItem")}
        </Button>
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          required
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>{t("likeness.confirm")}</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !ready}>
          {busy ? t("likeness.saving") : t("likeness.save")}
        </Button>
        {notice && (
          <span className="text-sm text-green-700 dark:text-green-400" role="status">
            {notice}
          </span>
        )}
      </div>
      <ErrorText error={error} />
    </form>
  );
}
