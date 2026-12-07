"use client";
/** Mein Konto → "Meine Stimme": how voices are named, and choosing and sampling the voice that reads aloud. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AiVoiceOption, MyVoiceView } from "@academy/contracts";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { blockedByConsent, useConsentMark } from "@/components/likeness-consents";
import { useErrorText } from "@/lib/use-error-text";

/** At most this many moods are named in a voice's line; the rest is "…". */
const MOODS_SHOWN = 6;

/**
 * How voices (speakers) are named: their name, their languages in the reader's language, and for
 * Mistral the moods they have (older voices) or that they take any mood (newer ones and own voices).
 */
export function useVoiceNames() {
  const { t, maybe, locale } = useI18n();
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([locale], { type: "language" });
    } catch {
      /* no language names for this locale: the codes are shown */
    }
    const language = (code: string) => {
      try {
        return names?.of(code) ?? code;
      } catch {
        return code;
      }
    };
    const languages = (v: AiVoiceOption) => (v.languages ?? []).map(language).join(", ");
    /** A mood in the reader's language, where we have a word for it; else as the vendor writes it. */
    const mood = (m: string) => maybe(`aiSetup.moods.${m}`) ?? m;
    const name = (v: AiVoiceOption) => (v.label && v.label !== v.id ? `${v.label} (${v.id})` : v.id);
    /** "Stimmungen: neutral, fröhlich …" or "jede Stimmung"; nothing for voices whose tone comes on its own. */
    const moods = (v: AiVoiceOption): string | null => {
      if (v.moods?.length) {
        const shown = v.moods.slice(0, MOODS_SHOWN).map(mood).join(", ");
        return t("aiSetup.voices.moods", { moods: v.moods.length > MOODS_SHOWN ? `${shown} …` : shown });
      }
      return v.tags ? t("aiSetup.voices.anyMood") : null;
    };
    /** A voice's line in a list; without its languages when the list is grouped by them. */
    const option = (v: AiVoiceOption, withLanguages = true) =>
      [name(v), withLanguages ? languages(v) : "", moods(v) ?? ""].filter(Boolean).join(" – ");
    return { language, languages, mood, name, moods, option };
  }, [t, maybe, locale]);
}

/**
 * A list of voices as options, grouped by their languages when there is more than one group (the
 * server sorts them by language, voices without one last); else as they come.
 */
export function VoiceOptions({ voices }: { voices: AiVoiceOption[] }) {
  const { t } = useI18n();
  const names = useVoiceNames();
  const groups: { key: string; label: string; voices: AiVoiceOption[] }[] = [];
  for (const v of voices) {
    const key = (v.languages ?? []).join(",");
    let group = groups.find((g) => g.key === key);
    if (!group)
      groups.push((group = { key, label: key ? names.languages(v) : t("aiSetup.voices.noLanguage"), voices: [] }));
    group.voices.push(v);
  }
  const mark = useConsentMark();
  // A saved voice of a real person without a given consent can't be chosen (ADR 0315).
  const options = (list: AiVoiceOption[], withLanguages: boolean) =>
    list.map((v) => (
      <option key={v.id} value={v.id} disabled={blockedByConsent(v)}>
        {names.option(v, withLanguages)}
        {mark(v) ? ` (${mark(v)})` : ""}
      </option>
    ));
  if (groups.length < 2) return <>{options(voices, true)}</>;
  return (
    <>
      {groups.map((g) => (
        <optgroup key={g.key || "-"} label={g.label}>
          {options(g.voices, false)}
        </optgroup>
      ))}
    </>
  );
}

/** Why no voice reads aloud: AI not offered, or no voice set up by the platform or the organisation. */
function unavailableReason(voice: MyVoiceView) {
  if (voice.reason === "ai_not_offered") return "ai_not_offered";
  return voice.whose === "platform" ? "no_voice_platform" : "no_voice_organisation";
}

/** The sample button's label: stop while playing, loading while fetching, else listen. */
function sampleLabel(t: ReturnType<typeof useI18n>["t"], playing: boolean, loadingSample: boolean): string {
  if (playing) return t("account.voice.stop");
  return loadingSample ? t("account.voice.loadingSample") : t("account.voice.sample");
}

/**
 * Mein Konto → "Meine Stimme": the voice that reads aloud to me (the KI-Mentor's answers), among
 * the voices of the provider that reads to me, in my language; when none reads to me, why and
 * where it is set up. "Probehören" reads a sample with the voice chosen (saved or not) and stores
 * nothing. Platform sessions too: they hear the platform's voice.
 */
export function MyVoiceCard({ token }: { token: string }) {
  const { t } = useI18n();
  const names = useVoiceNames();
  const errorText = useErrorText();
  const { run, view: feedback, setError } = useFeedback();
  const [voice, setVoice] = useState<MyVoiceView | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<{ el: HTMLAudioElement; url: string } | null>(null);

  const load = useCallback(
    () =>
      api.myVoice(token).then(
        (v) => {
          setVoice(v);
          setValue(v.chosen ?? "");
        },
        // Without the view (an older server, no access) the section stays hidden.
        () => setVoice(null),
      ),
    [token],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const stop = useCallback(() => {
    const a = audio.current;
    audio.current = null;
    if (a) {
      a.el.pause();
      URL.revokeObjectURL(a.url);
    }
    setPlaying(false);
  }, []);
  useEffect(() => stop, [stop]);

  if (!voice) return null;
  if (!voice.available) {
    const why = unavailableReason(voice);
    return (
      <Card className="space-y-2" data-testid="my-voice">
        <h2 className="font-semibold">{t("account.voice.title")}</h2>
        <p className="text-sm text-slate-500" data-testid="my-voice-unavailable">
          {t(`account.voice.unavailable.${why}`)}
        </p>
      </Card>
    );
  }
  const view = voice;
  const saved = view.chosen ?? "";
  const changed = value.trim() !== saved;
  const byId = (id: string | null) => (id ? view.voices.find((v) => v.id === id) : undefined);
  const current = byId(view.current);
  const automatic =
    !view.chosen && view.current
      ? t("account.voice.automaticIs", { name: current?.label ?? view.current })
      : t("account.voice.automatic");
  // The saved voice, when the list (now) doesn't have it.
  const extra = [view.chosen].filter((id): id is string => Boolean(id) && !byId(id!));
  const shownVoice = byId(value || view.current);

  function save() {
    setBusy(true);
    stop();
    void run(async () => {
      try {
        await api.saveMyVoice(token, value.trim() || null);
        await load();
        return t("account.voice.saved");
      } finally {
        setBusy(false);
      }
    });
  }

  async function sample() {
    if (audio.current) return stop();
    setLoadingSample(true);
    setError(null);
    try {
      const blob = await api.sampleMyVoice(token, value.trim() || undefined);
      const url = URL.createObjectURL(blob);
      const el = new Audio(url);
      audio.current = { el, url };
      el.onended = stop;
      el.onerror = stop;
      setPlaying(true);
      await el.play();
    } catch (e) {
      stop();
      // The browser may refuse to play (autoplay rules); else the server's error.
      setError(e instanceof Error && e.name === "NotAllowedError" ? t("account.voice.playBlocked") : errorText(e));
    } finally {
      setLoadingSample(false);
    }
  }

  const details = shownVoice
    ? [names.languages(shownVoice), names.moods(shownVoice) ?? ""].filter(Boolean).join(" · ")
    : "";

  return (
    <Card className="space-y-4" data-testid="my-voice">
      <div>
        <h2 className="font-semibold">{t("account.voice.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          {t("account.voice.hint", { language: names.language(view.language) })}
        </p>
        {view.fallback && (
          <p className="mt-1 text-sm text-amber-700 dark:text-amber-300" data-testid="my-voice-fallback">
            {t(view.whose === "platform" ? "account.voice.fallbackPlatform" : "account.voice.fallbackOrganisation", {
              language: names.language(view.wanted),
            })}
          </p>
        )}
      </div>
      {feedback}
      {view.listed && view.voices.length ? (
        <Field label={t("account.voice.voice")} hint={details || undefined}>
          <Select value={value} onChange={(e) => setValue(e.target.value)} data-testid="my-voice-select">
            <option value="">{automatic}</option>
            {extra.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
            <VoiceOptions voices={view.voices} />
          </Select>
        </Field>
      ) : (
        <Field label={t("account.voice.voice")} hint={t("account.voice.typedHint", { automatic })}>
          <Input
            value={value}
            maxLength={200}
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
            data-testid="my-voice-input"
          />
        </Field>
      )}
      <p className="text-xs text-slate-500">
        {view.moods ? t("account.voice.moodsNote") : t("account.voice.toneNote")}
      </p>
      {view.limited && <p className="text-xs text-amber-700 dark:text-amber-300">{t("account.voice.limited")}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" disabled={busy || !changed} onClick={save}>
          {busy ? t("account.voice.saving") : t("common.save")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={loadingSample}
          onClick={() => void sample()}
          aria-pressed={playing}
          data-testid="my-voice-sample"
        >
          {sampleLabel(t, playing, loadingSample)}
        </Button>
        <span className="text-xs text-slate-500">{t("account.voice.sampleHint")}</span>
      </div>
    </Card>
  );
}
