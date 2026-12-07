"use client";

/** Picking an avatar and a voice. */

import { useCallback, useEffect, useRef, useState } from "react";
import { type AiAvatar, type AiVoice, type VideoProvider } from "@academy/contracts";
import { PROVIDER_NAMES } from "@/components/integration-settings";
import { Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { blockedByConsent, useConsentMark } from "@/components/likeness-consents";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ProxiedAudio, ProxiedImage } from "@/components/signed-in-media";
import { SMALL } from "./common";

/** Choose an avatar: the provider's gallery, or an id pasted from the provider. */
export function AvatarPicker({
  provider,
  onPick,
  onClose,
}: {
  provider: VideoProvider;
  onPick: (a: AiAvatar) => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const consentMark = useConsentMark();
  const errorText = useErrorText();
  const [ownership, setOwnership] = useState<"public" | "private">("public");
  const [gender, setGender] = useState<"" | "female" | "male">("");
  const [items, setItems] = useState<AiAvatar[]>([]);
  const [next, setNext] = useState<string | null>(null);
  /** How many match, once the provider's whole list was searched. */
  const [total, setTotal] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  /** The search as sent: the text box, a moment after the last key. */
  const [query, setQuery] = useState("");
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Only the latest search's answer counts (an older one may come back later). */
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(filter.trim()), 300);
    return () => clearTimeout(timer);
  }, [filter]);

  // Searching and filtering happen at the Academy over all of the provider's avatars, not in what is shown.
  const load = useCallback(
    async (page?: string) => {
      if (!session) return;
      const run = ++latest.current;
      setBusy(true);
      setError(null);
      try {
        const r = await api.aiAvatars(session.token, provider, {
          ownership,
          token: page,
          q: query || undefined,
          gender: gender || undefined,
        });
        if (run !== latest.current) return;
        setItems((all) => (page ? [...all, ...r.items] : r.items));
        setNext(r.next);
        setTotal(r.total ?? null);
      } catch (err) {
        if (run === latest.current) setError(errorText(err));
      } finally {
        if (run === latest.current) setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load uses only session.token, which is listed; a new session object with the same token needs no new search
    [session?.token, provider, ownership, query, gender, errorText],
  );
  useEffect(() => void load(), [load]);

  const searching = Boolean(query || gender);
  const takePasted = () => {
    const id = pasted.trim();
    if (id) onPick({ id, name: id, imageUrl: null, videoUrl: null, gender: null, defaultVoiceId: null, own: true });
  };
  const shown = items;
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1">
          <Field label={t("studio.ai.searchAvatars")}>
            <Input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              placeholder={t("studio.ai.searchAvatarsPlaceholder")}
            />
          </Field>
        </div>
        <Field label={t("studio.ai.gender")}>
          <Select value={gender} onChange={(e) => setGender(e.target.value as "" | "female" | "male")}>
            <option value="">{t("studio.ai.genders.all")}</option>
            <option value="female">{t("studio.ai.genders.female")}</option>
            <option value="male">{t("studio.ai.genders.male")}</option>
          </Select>
        </Field>
        {provider === "heygen" && (
          <Field label={t("studio.ai.ownership")}>
            <Select value={ownership} onChange={(e) => setOwnership(e.target.value as "public" | "private")}>
              <option value="public">{t("studio.ai.stockAvatars")}</option>
              <option value="private">{t("studio.ai.ownAvatars")}</option>
            </Select>
          </Field>
        )}
        <Button type="button" variant="ghost" className={SMALL} onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </div>
      <ErrorText error={error} />
      <ul className="grid max-h-96 grid-cols-2 gap-2 overflow-auto sm:grid-cols-3 lg:grid-cols-5">
        {shown.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onPick(a)}
              disabled={blockedByConsent(a)}
              title={blockedByConsent(a) ? t("likeness.blockedHint") : undefined}
              className="w-full overflow-hidden rounded-lg border border-slate-200 text-left hover:border-brand-500 focus:border-brand-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700"
            >
              {a.imageUrl ? (
                <ProxiedImage
                  src={a.imageUrl}
                  lazy
                  className="aspect-square w-full bg-slate-100 object-cover dark:bg-slate-800"
                />
              ) : (
                <div className="flex aspect-square w-full items-center justify-center bg-slate-100 text-2xl font-semibold text-slate-400 dark:bg-slate-800">
                  {a.name.slice(0, 1)}
                </div>
              )}
              <span className="block truncate px-2 py-1 text-xs">{a.name}</span>
              {consentMark(a) && (
                <span className="block truncate px-2 pb-1 text-[11px] text-amber-700 dark:text-amber-300">
                  {consentMark(a)}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {busy && (
        <p className="text-xs text-slate-500" role="status">
          {searching ? t("studio.ai.searchingAll", { provider: PROVIDER_NAMES[provider] }) : t("common.loading")}
        </p>
      )}
      {!busy && total !== null && searching && total > 0 && (
        <p className="text-xs text-slate-500" role="status">
          {t("studio.ai.avatarsFound", { count: total })}
        </p>
      )}
      {!busy && shown.length === 0 && (
        <p className="text-sm text-slate-500" role="status">
          {searching
            ? t("studio.ai.noAvatarsAtProvider", { provider: PROVIDER_NAMES[provider] })
            : t("studio.ai.noAvatars")}
        </p>
      )}
      {next && (
        <Button type="button" variant="secondary" className={SMALL} disabled={busy} onClick={() => void load(next)}>
          {t("studio.ai.more")}
        </Button>
      )}
      {/* Not a form: the picker sits inside the video's form, and Enter here must not start the video. */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <Field
            label={t("studio.ai.pasteAvatar")}
            hint={provider === "synthesia" ? t("studio.ai.pasteAvatarSynthesia") : undefined}
          >
            <Input
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                takePasted();
              }}
              spellCheck={false}
            />
          </Field>
        </div>
        <Button type="button" variant="secondary" className={SMALL} disabled={!pasted.trim()} onClick={takePasted}>
          {t("studio.ai.use")}
        </Button>
      </div>
    </div>
  );
}

/** HeyGen voices, filtered by language, with a sample to listen to. */
export function VoiceSelect({
  provider,
  value,
  onChange,
}: {
  provider: VideoProvider;
  value: string;
  onChange: (id: string) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const consentMark = useConsentMark();
  const [language, setLanguage] = useState("");
  const [voices, setVoices] = useState<AiVoice[]>([]);

  useEffect(() => {
    if (!session || provider !== "heygen") return;
    const id = setTimeout(() => {
      api.aiVoices(session.token, provider, { language: language.trim() || undefined }).then(
        (r) => setVoices(r.items),
        () => setVoices([]),
      );
    }, 300);
    return () => clearTimeout(id);
  }, [session, provider, language]);

  if (provider === "synthesia") {
    return (
      <Field label={t("studio.ai.voice")} hint={t("studio.ai.voiceSynthesia")}>
        <Input value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
      </Field>
    );
  }
  const chosen = voices.find((v) => v.id === value);
  return (
    <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <Field label={t("studio.ai.voiceLanguage")}>
        <Input
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          placeholder={t("studio.ai.voiceLanguagePlaceholder")}
        />
      </Field>
      <Field label={t("studio.ai.voice")}>
        <Select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("studio.ai.avatarVoice")}</option>
          {value && !chosen && <option value={value}>{value}</option>}
          {voices.map((v) => (
            <option key={v.id} value={v.id} disabled={blockedByConsent(v)}>
              {[v.name, v.language, v.gender, consentMark(v)].filter(Boolean).join(" · ")}
            </option>
          ))}
        </Select>
      </Field>
      {chosen?.previewUrl && (
        <ProxiedAudio key={chosen.previewUrl} src={chosen.previewUrl} className="h-8 sm:col-span-2" />
      )}
    </div>
  );
}
