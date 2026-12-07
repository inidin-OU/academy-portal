"use client";
// Camera and microphone for live sessions: the local media, the settings, and the lobby before joining.
import { useEffect, useRef, useState } from "react";
import {
  loadBackground,
  loadCustomImage,
  pictureFromFile,
  saveBackground,
  saveCustomImage,
  type CameraBackground,
} from "@/lib/camera-background";
import { timeUntil, type Countdown } from "@/lib/countdown";
import { useI18n } from "@/lib/i18n";
import { useAudioLevel, useDevices, type LocalMedia } from "@/lib/use-local-media";
import { CameraBackgroundPicker } from "./studio/camera-background-picker";
import Link from "next/link";
import type { LiveSession } from "@academy/contracts";
import { Icon } from "./live-room/shell";
import { PrivacyLinks } from "./privacy-links";
import { readJsonChoice, writeJsonChoice } from "@/lib/device-storage";
import { RememberOnDevice } from "./remember-on-device";

/** Devices and background chosen for live rooms: for this session, on this device only when asked (ADR 0314). */
export interface MediaPrefs {
  cameraId?: string;
  micId?: string;
  background: CameraBackground;
}

const DEVICES_KEY = "academy.live.devices";

export function loadMediaPrefs(): MediaPrefs {
  const devices = readJsonChoice<{ cameraId?: string; micId?: string }>(DEVICES_KEY) ?? {};
  return { cameraId: devices.cameraId, micId: devices.micId, background: loadBackground() };
}

export function saveMediaPrefs(prefs: MediaPrefs): void {
  writeJsonChoice(DEVICES_KEY, { cameraId: prefs.cameraId, micId: prefs.micId });
  saveBackground(prefs.background);
}

/** One's own camera picture, mirrored like a mirror, as others will see it (background included). */
export function SelfView({ stream, className = "" }: { stream: MediaStream | null; className?: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLVideoElement>(null);
  const video = stream?.getVideoTracks()[0] ?? null;
  useEffect(() => {
    if (ref.current) ref.current.srcObject = video ? new MediaStream([video]) : null;
  }, [video]);
  return (
    <div className={`relative overflow-hidden rounded-xl bg-slate-900 ${className}`}>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className={`aspect-video w-full -scale-x-100 object-cover ${video ? "" : "invisible"}`}
      />
      {!video && (
        <span className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-slate-400">
          {t("live.lobby.cameraIsOff")}
        </span>
      )}
    </div>
  );
}

function LevelMeter({ stream }: { stream: MediaStream | null }) {
  const { t } = useI18n();
  const level = useAudioLevel(stream);
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-[#e1e8f3]"
      role="meter"
      aria-label={t("live.lobby.level")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
    >
      <div
        className="h-full rounded-full bg-teal-400 transition-[width] duration-100"
        style={{ width: `${Math.round(level * 100)}%` }}
      />
    </div>
  );
}

/** Choosing camera, microphone and background; used before joining and from the room. */
export function MediaSettings({
  media,
  prefs,
  onPrefs,
}: {
  media: LocalMedia;
  prefs: MediaPrefs;
  onPrefs: (p: MediaPrefs) => void;
}) {
  const { t } = useI18n();
  const { cameras, microphones } = useDevices(media.stream);
  const [customImage, setCustomImage] = useState<string | null>(null);
  useEffect(() => setCustomImage(loadCustomImage()), []);
  const select = "w-full rounded-lg border border-[#cfd9e8] bg-white px-2.5 py-2 text-sm text-[#142c50]";
  const label = "mb-1 block text-xs font-semibold text-[#5b6b84]";
  return (
    <div className="space-y-4 text-[#142c50]">
      <div>
        <label className={label} htmlFor="live-camera">
          {t("live.lobby.camera")}
        </label>
        <select
          id="live-camera"
          className={select}
          value={prefs.cameraId ?? ""}
          onChange={(e) => onPrefs({ ...prefs, cameraId: e.target.value || undefined })}
        >
          <option value="">{t("live.lobby.defaultDevice")}</option>
          {cameras.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || t("live.lobby.cameraNumber", { number: i + 1 })}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={label} htmlFor="live-mic">
          {t("live.lobby.microphone")}
        </label>
        <select
          id="live-mic"
          className={select}
          value={prefs.micId ?? ""}
          onChange={(e) => onPrefs({ ...prefs, micId: e.target.value || undefined })}
        >
          <option value="">{t("live.lobby.defaultDevice")}</option>
          {microphones.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || t("live.lobby.microphoneNumber", { number: i + 1 })}
            </option>
          ))}
        </select>
        {media.micOn && (
          <div className="mt-2">
            <LevelMeter stream={media.stream} />
          </div>
        )}
      </div>
      <CameraBackgroundPicker
        value={prefs.background}
        customImage={customImage}
        onChange={(background) => onPrefs({ ...prefs, background })}
        light
        onPickImage={async (file) => {
          const dataUrl = await pictureFromFile(file);
          saveCustomImage(dataUrl);
          setCustomImage(dataUrl);
          onPrefs({ ...prefs, background: { kind: "image", dataUrl } });
        }}
      />
      {media.backgroundFailed && <p className="text-xs text-amber-700">{t("live.lobby.backgroundFailed")}</p>}
      <RememberOnDevice group="media" className="text-xs text-[#5b6b84]" />
    </div>
  );
}

/** Minutes and seconds until a moment, ticking; null once it has passed. */
function useCountdown(at: string): Countdown | null {
  const { zone } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return timeUntil(new Date(at), new Date(now), zone);
}

/**
 * What the lobby says about a recording (ADR 0309): only presenters are recorded (for the others), it starts by itself
 * or has run, or the host may start it.
 */
const recordingNoteKey = (session: LiveSession, canPresent: boolean) =>
  session.recordingScope === "presenters" && !canPresent
    ? "live.recordingConsent.lobbyPresenters"
    : session.recordingMode === "auto" || session.recordingRan
      ? "live.recordingConsent.lobbyAuto"
      : "live.recordingConsent.lobbyManual";

/**
 * Before joining: what the session is, how long until it starts, oneself on camera, devices and
 * background, and whether to come in with camera and microphone on. Nothing is sent until one joins.
 */
export function LiveLobby({
  session,
  waiting,
  media,
  prefs,
  onPrefs,
  canSpeak,
  canPresent = false,
  onEnter,
}: {
  session: LiveSession;
  /** People in the session already. */
  waiting: number;
  media: LocalMedia;
  prefs: MediaPrefs;
  onPrefs: (p: MediaPrefs) => void;
  /** Whether one may speak once inside (attendees need permission first). */
  canSpeak: boolean;
  /** Host or presenter: a "presenters only" recording takes them in. */
  canPresent?: boolean;
  onEnter: () => void;
}) {
  const { t, dateTime } = useI18n();
  const countdown = useCountdown(session.scheduledStart);
  const pad = (n: number) => String(n).padStart(2, "0");
  const round =
    "grid size-12 place-items-center rounded-full bg-white/90 text-[#142c50] shadow transition hover:bg-white";
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex h-16 shrink-0 items-center gap-3 px-5">
        <span className="grid size-9 place-items-center rounded-lg bg-teal-500 text-sm font-bold text-[#06211f]">
          A
        </span>
        <span className="text-sm font-semibold">{t("live.title")}</span>
        <span className="flex-1" />
        <Link href="/live" className="text-sm text-[#5b6b84] hover:text-[#142c50]">
          {t("live.back")}
        </Link>
      </header>
      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-5 pb-10 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section className="flex min-w-0 flex-col gap-5">
          <div>
            <p className="text-xs font-semibold tracking-wider text-teal-700">
              {t("live.lobby.kicker")}
              {session.series &&
                ` · ${t("live.series.part", { index: session.series.index, count: session.series.count }).toLocaleUpperCase()}`}
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight break-words">{session.title}</h1>
            <p className="mt-2 text-[#5b6b84]">
              {dateTime(session.scheduledStart)} · {t("live.lobby.with", { name: session.hostName })}
              {session.courseTitle ? ` · ${t("live.shell.course", { course: session.courseTitle })}` : ""}
            </p>
          </div>
          <div className="relative aspect-video overflow-hidden rounded-3xl bg-[#1a3865]">
            <SelfView stream={media.stream} className="size-full" />
            <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-3">
              <button
                type="button"
                onClick={() => media.setMicOn(!media.micOn)}
                aria-pressed={media.micOn}
                aria-label={media.micOn ? t("live.room.mute") : t("live.lobby.testMic")}
                title={media.micOn ? t("live.room.mute") : t("live.lobby.testMic")}
                className={round}
              >
                <Icon name={media.micOn ? "mic" : "micOff"} />
              </button>
              <button
                type="button"
                onClick={() => media.setCamOn(!media.camOn)}
                aria-pressed={media.camOn}
                aria-label={media.camOn ? t("live.room.stopVideo") : t("live.room.startVideo")}
                title={media.camOn ? t("live.room.stopVideo") : t("live.room.startVideo")}
                className={round}
              >
                <Icon name={media.camOn ? "video" : "videoOff"} />
              </button>
            </div>
          </div>
          {session.description && <p className="whitespace-pre-line text-sm text-[#3d4f6b]">{session.description}</p>}
        </section>
        <aside className="flex flex-col gap-4 lg:pt-24">
          {countdown && (
            <div className="rounded-2xl border border-[#e1e8f3] bg-white p-5">
              <p className="text-sm text-[#5b6b84]">{t("live.lobby.startsIn")}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-center">
                {countdown.map(({ unit, value }) => (
                  <span key={unit} className="rounded-xl bg-[#f4f7fb] py-3">
                    <b className="block text-3xl font-bold tabular-nums">
                      {unit === "minutes" || unit === "seconds" ? pad(value) : value}
                    </b>
                    <span className="text-xs text-[#5b6b84]">{t(`live.lobby.units.${unit}`, { count: value })}</span>
                  </span>
                ))}
              </div>
              {waiting > 0 && (
                <p className="mt-3 text-sm text-[#3d4f6b]">{t("live.lobby.waiting", { count: waiting })}</p>
              )}
            </div>
          )}
          <div className="rounded-2xl border border-[#e1e8f3] bg-white p-5">
            <MediaSettings media={media} prefs={prefs} onPrefs={onPrefs} />
          </div>
          <button
            type="button"
            onClick={onEnter}
            className="h-14 rounded-2xl bg-teal-500 text-base font-bold text-[#06211f] transition hover:bg-teal-600 hover:text-white"
          >
            {t("live.lobby.enter")}
          </button>
          {/* Said before anyone joins: whether it is recorded, and that nobody is without agreeing (ADR 0309). */}
          {session.recordingMode !== "off" && !session.hasRecording && (
            <p className="flex items-start gap-2 text-sm font-medium text-[#c2412f]">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#ff6b5f]" aria-hidden />
              {t(recordingNoteKey(session, canPresent))}
            </p>
          )}
          {!canSpeak && <p className="text-sm text-[#3d4f6b]">{t("live.lobby.micAfterPermission")}</p>}
          {media.failed && <p className="text-sm text-red-700">{t("live.room.mediaError")}</p>}
          <p className="text-xs leading-relaxed text-[#5b6b84]">{t("live.lobby.privacy")}</p>
          <PrivacyLinks purpose="live" className="text-xs text-[#5b6b84]" />
        </aside>
      </div>
    </div>
  );
}
