"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { AiAvatar, LiveTutorSettings, LiveTutorState } from "@academy/contracts";
import { Badge, Button, buttonClass, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { blockedByConsent, useConsentMark } from "@/components/likeness-consents";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { ensureVoiceNotice } from "@/lib/privacy-choices";
import { AvatarLink, type AvatarEvent } from "@/lib/avatar-link";
import { ProxiedImage } from "@/components/signed-in-media";
import { PlatformNotSetUp } from "@/components/platform-not-set-up";

const SMALL = "px-2.5 py-1 text-xs";
const LANGUAGES = ["en", "de", "fr", "es", "it", "nl", "pt", "pl"] as const;

/** Course editor → Settings: the talking LiveAvatar tutor of this course. */
export function LiveTutorSettingsCard({ courseId }: { courseId: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const consentMark = useConsentMark();
  const errorText = useErrorText();
  const [tutor, setTutor] = useState<LiveTutorSettings | null>(null);
  const [form, setForm] = useState({
    enabled: false,
    avatarId: "",
    voiceId: "",
    language: "en",
    maxSessionMinutes: 10,
    dailyMinutes: 30,
  });
  const [avatars, setAvatars] = useState<AiAvatar[]>([]);
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The token alone, so a refreshed session object does not load the form again over what is typed.
  const token = session?.token;

  useEffect(() => {
    if (!token) return;
    api.liveTutorSettings(token, courseId).then(
      ({ tutor: s }) => {
        setTutor(s);
        setForm({
          enabled: s.enabled,
          avatarId: s.avatarId ?? "",
          voiceId: s.voiceId ?? "",
          language: s.language,
          maxSessionMinutes: s.maxSessionMinutes,
          dailyMinutes: s.dailyMinutes,
        });
      },
      (err) => setError(errorText(err)),
    );
  }, [token, courseId, errorText]);

  const connected = tutor?.connected ?? false;
  useEffect(() => {
    if (!token || !connected) return;
    api.liveTutorAvatars(token, own ? { own: "1" } : {}).then(
      (r) => setAvatars(r.items),
      (err) => setError(errorText(err)),
    );
  }, [token, connected, own, errorText]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { tutor: s } = await api.saveLiveTutorSettings(session.token, courseId, {
        ...form,
        voiceId: form.voiceId || null,
      });
      setTutor(s);
      setNotice(
        s.enabled
          ? s.contextError
            ? t("author.tutor.savedLater")
            : t("author.tutor.saved")
          : t("author.tutor.savedOff"),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!session || !tutor) return error ? <ErrorText error={error} /> : null;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("author.tutor.title")}</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("author.tutor.intro")}</p>
        </div>
        {tutor.enabled && (
          <Badge tone={tutor.contextReady ? "green" : "amber"}>
            {tutor.contextReady ? t("author.tutor.ready") : t("author.tutor.notReady")}
          </Badge>
        )}
      </div>
      {/* Learners can't talk to it while the platform's media server or relay is missing. */}
      {tutor.platformMissing && <PlatformNotSetUp feature="liveMedia" help="avatars/live-avatars" inline />}
      {!connected ? (
        <div className="space-y-2 text-sm text-slate-500">
          <p>{t("author.tutor.notConnected")}</p>
          {can(session.user, "manageOrg") && (
            <Link href="/admin/integrations" className={buttonClass("secondary")}>
              {t("author.tutor.connect")}
            </Link>
          )}
        </div>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
            />
            {t("author.tutor.enabled")}
          </label>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{t("author.tutor.avatar")}</p>
              <Select
                value={own ? "own" : "public"}
                onChange={(e) => setOwn(e.target.value === "own")}
                className="w-auto"
              >
                <option value="public">{t("author.tutor.publicAvatars")}</option>
                <option value="own">{t("author.tutor.ownAvatars")}</option>
              </Select>
            </div>
            <ul
              className="grid max-h-72 grid-cols-3 gap-2 overflow-auto sm:grid-cols-5 lg:grid-cols-6"
              role="radiogroup"
              aria-label={t("author.tutor.avatar")}
            >
              {avatars.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={form.avatarId === a.id}
                    onClick={() =>
                      setForm((f) => ({ ...f, avatarId: a.id, voiceId: f.voiceId || a.defaultVoiceId || "" }))
                    }
                    disabled={blockedByConsent(a)}
                    title={blockedByConsent(a) ? t("likeness.blockedHint") : undefined}
                    className={`w-full overflow-hidden rounded-lg border text-left disabled:cursor-not-allowed disabled:opacity-60 ${form.avatarId === a.id ? "border-brand-500 ring-2 ring-brand-500" : "border-slate-200 dark:border-slate-700"}`}
                  >
                    {a.imageUrl ? (
                      <ProxiedImage
                        src={a.imageUrl}
                        lazy
                        className="aspect-square w-full bg-slate-100 object-cover dark:bg-slate-800"
                      />
                    ) : (
                      <div className="aspect-square w-full bg-slate-100 dark:bg-slate-800" />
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
            {avatars.length === 0 && <p className="text-sm text-slate-500">{t("author.tutor.noAvatars")}</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t("author.tutor.language")}>
              <Select value={form.language} onChange={(e) => setForm((f) => ({ ...f, language: e.target.value }))}>
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("author.tutor.maxSession")}>
              <Input
                type="number"
                min={1}
                max={30}
                value={form.maxSessionMinutes}
                onChange={(e) => setForm((f) => ({ ...f, maxSessionMinutes: Number(e.target.value) || 1 }))}
              />
            </Field>
            <Field label={t("author.tutor.daily")}>
              <Input
                type="number"
                min={1}
                max={240}
                value={form.dailyMinutes}
                onChange={(e) => setForm((f) => ({ ...f, dailyMinutes: Number(e.target.value) || 1 }))}
              />
            </Field>
          </div>
          <p className="text-xs text-slate-500">{t("author.tutor.voiceHint")}</p>
          <p className="text-xs text-slate-500">{t("author.tutor.costs")}</p>
          <Button type="submit" disabled={busy || !form.avatarId}>
            {busy ? t("author.tutor.saving") : t("common.save")}
          </Button>
          {notice && (
            <p className="text-sm text-green-700 dark:text-green-400" role="status">
              {notice}
            </p>
          )}
          {tutor.contextError && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {t("author.tutor.contextError", { error: tutor.contextError })}
            </p>
          )}
        </form>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

/** Whether this course has a live tutor for the signed-in learner, and how many seconds are left today. */
export function useLiveTutor(courseId: string): [LiveTutorState | null, () => void] {
  const { session } = useAuth();
  const [state, setState] = useState<LiveTutorState | null>(null);
  const load = useCallback(() => {
    if (session && courseId) api.liveTutor(session.token, courseId).then(setState, () => setState(null));
  }, [session, courseId]);
  useEffect(load, [load]);
  return [state, load];
}

interface Line {
  id: number;
  who: "you" | "tutor";
  text: string;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

/** Talking to the course's tutor: the avatar's video, the microphone, and what both said. */
export function LiveTutorPanel({
  courseId,
  state,
  onEnded,
}: {
  courseId: string;
  state: LiveTutorState;
  onEnded: () => void;
}) {
  const { session } = useAuth();
  const i18n = useI18n();
  const { t } = i18n;
  const errorText = useErrorText();
  const videoRef = useRef<HTMLVideoElement>(null);
  const live = useRef<{ link: AvatarLink; id: string } | null>(null);
  const [phase, setPhase] = useState<"idle" | "connecting" | "live">("idle");
  const [pushToTalk, setPushToTalk] = useState(false);
  const [talking, setTalking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [left, setLeft] = useState(state.maxSessionSeconds);
  const [lines, setLines] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);

  const finish = useCallback(async () => {
    const current = live.current;
    live.current = null;
    setPhase("idle");
    if (!current) return;
    current.link.close();
    if (session) await api.endLiveTutor(session.token, current.id).catch(() => {});
    onEnded();
  }, [session, onEnded]);

  // Leaving the page ends the session (and its billing).
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => () => void finishRef.current(), []);

  useEffect(() => {
    if (phase !== "live") return;
    const id = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, [phase]);
  useEffect(() => {
    if (phase === "live" && left <= 0) void finish();
  }, [phase, left, finish]);

  async function start() {
    if (!session) return;
    // The picture comes from LiveAvatar (HeyGen), the voice that hears and answers from OpenAI, both through our servers: the first time after its notice (ADR 0292, 0335).
    if (
      !(await ensureVoiceNotice(
        session.token,
        { vendors: ["liveavatar", "openai"], whose: null, avatar: true },
        i18n,
        askConfirm,
      ))
    )
      return;
    setError(null);
    setLines([]);
    setPhase("connecting");
    try {
      const { session: s } = await api.startLiveTutor(session.token, courseId, { pushToTalk });
      let n = 0;
      const add = (who: Line["who"], text: string) =>
        text.trim() && setLines((all) => [...all.slice(-49), { id: ++n, who, text: text.trim() }]);
      const said = (e: AvatarEvent) => (typeof e.transcript === "string" ? e.transcript : "");
      const link = new AvatarLink(s, {
        onStream: (stream) => {
          const el = videoRef.current;
          if (!el) return;
          el.srcObject = stream;
          if (stream) void el.play().catch(() => {});
        },
        onEvent: (e) => {
          if (e.type === "conversation.item.input_audio_transcription.completed") add("you", said(e));
          else if (e.type === "response.output_audio_transcript.done") add("tutor", said(e));
        },
        onClosed: () => void finishRef.current(),
      });
      live.current = { link, id: s.id };
      await link.start();
      // Talking freely: the microphone is on from the start; held to talk: only while the button is held.
      if (!pushToTalk) await link.listen(true);
      setLeft(s.maxSeconds);
      setMuted(false);
      setPhase("live");
    } catch (err) {
      setError(errorText(err));
      await finish();
    }
  }

  async function toggleMute() {
    const link = live.current?.link;
    if (!link) return;
    await link.listen(muted).catch((err: unknown) => setError(errorText(err)));
    setMuted(!muted);
  }

  async function talk(on: boolean) {
    const link = live.current?.link;
    if (!link || on === talking) return;
    setTalking(on);
    if (on) link.interrupt();
    await link.listen(on).catch((err: unknown) => {
      setTalking(false);
      setError(errorText(err));
    });
  }

  function send(e: FormEvent) {
    e.preventDefault();
    const text = typed.trim();
    if (!text || !live.current) return;
    live.current.link.ask(text);
    setLines((all) => [...all.slice(-49), { id: Date.now(), who: "you", text }]);
    setTyped("");
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t("learn.tutor.title")}</h2>
        <span className="text-xs text-slate-500 tabular-nums">
          {phase === "live"
            ? t("learn.tutor.left", { time: clock(left) })
            : t("learn.tutor.today", { time: clock(state.remainingSeconds) })}
        </span>
      </div>
      <p className="text-xs text-slate-500">{t("learn.tutor.disclosure")}</p>
      <div className="relative overflow-hidden rounded-xl bg-slate-900">
        <video ref={videoRef} autoPlay playsInline className="aspect-video w-full" />
        {phase !== "live" && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-sm text-white/80">
            {phase === "connecting" ? t("learn.tutor.connecting") : t("learn.tutor.idle")}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {phase === "idle" ? (
          <>
            <Button onClick={() => void start()} disabled={state.maxSessionSeconds < 30}>
              {t("learn.tutor.start")}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={pushToTalk} onChange={(e) => setPushToTalk(e.target.checked)} />
              {t("learn.tutor.pushToTalk")}
            </label>
          </>
        ) : (
          <>
            {pushToTalk ? (
              <Button
                variant={talking ? "primary" : "secondary"}
                disabled={phase !== "live"}
                onPointerDown={() => void talk(true)}
                onPointerUp={() => void talk(false)}
                onPointerLeave={() => void talk(false)}
                onKeyDown={(e) => e.key === " " && void talk(true)}
                onKeyUp={(e) => e.key === " " && void talk(false)}
              >
                {talking ? t("learn.tutor.talking") : t("learn.tutor.holdToTalk")}
              </Button>
            ) : (
              <Button variant="secondary" disabled={phase !== "live"} onClick={() => void toggleMute()}>
                {muted ? t("learn.tutor.unmute") : t("learn.tutor.mute")}
              </Button>
            )}
            <Button variant="ghost" className="text-red-600" onClick={() => void finish()}>
              {t("learn.tutor.end")}
            </Button>
          </>
        )}
      </div>
      {state.maxSessionSeconds < 30 && phase === "idle" && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("learn.tutor.usedUp")}</p>
      )}
      {phase === "live" && (
        <form onSubmit={send} className="flex gap-2">
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={t("learn.tutor.typePlaceholder")}
            aria-label={t("learn.tutor.typePlaceholder")}
          />
          <Button type="submit" variant="secondary" className={SMALL} disabled={!typed.trim()}>
            {t("learn.tutor.send")}
          </Button>
        </form>
      )}
      {lines.length > 0 && (
        <ol className="max-h-56 space-y-1 overflow-auto text-sm" aria-live="polite">
          {lines.map((l) => (
            <li key={l.id}>
              <span className="font-medium">{l.who === "you" ? t("learn.tutor.you") : t("learn.tutor.tutor")}:</span>{" "}
              {l.text}
            </li>
          ))}
        </ol>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
