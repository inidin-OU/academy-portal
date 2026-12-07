"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

/** Where a picture sits, for the recording (it mirrors the stage): see StageRecorder. */
export type StageRole = "content" | "pip" | "tile" | "audience";

export function VideoTile({
  userId,
  stream,
  name,
  local,
  small,
  role = "tile",
  fill,
}: {
  /** Whose picture: the recording takes it in only if they agreed (ADR 0309). */
  userId: string;
  stream: MediaStream;
  name: string;
  local?: boolean;
  small?: boolean;
  role?: StageRole;
  /** Fills its box (the stage in full screen) instead of keeping 16:9. */
  fill?: boolean;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const hasVideo = stream.getVideoTracks().length > 0;
  const hasAudio = stream.getAudioTracks().length > 0;
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-[#1a3865] ${small ? "w-40 shrink-0" : ""} ${fill ? "h-full" : ""}`}
    >
      {/* Plays the sound too; with sound only, the initial stands in for the picture. */}
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={local}
        data-stage={role}
        data-name={name}
        data-user={userId}
        className={`w-full object-cover ${fill ? "h-full" : "aspect-video"} ${hasVideo ? "" : "invisible"}`}
      />
      {!hasVideo && (
        <span
          aria-hidden
          className="absolute inset-0 flex items-center justify-center text-2xl font-semibold text-white"
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-slate-950/70 px-2 py-0.5 text-xs text-white">
        {hasAudio && <span aria-label={t("live.room.micOnLabel")}>🎙</span>}
        {local ? t("live.room.you", { name }) : name}
      </span>
    </div>
  );
}

/** What is presented (a shared screen), as large as the stage allows, never cropped. */
function ContentView({ stream, label }: { stream: MediaStream; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      data-stage="content"
      data-name={label}
      aria-label={label}
      className="size-full object-contain"
    />
  );
}

/** The presenter's camera as a small circle in the bottom corner, over what they present. */
function CameraCircle({
  userId,
  stream,
  name,
  local,
}: {
  userId: string;
  stream: MediaStream;
  name: string;
  local?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const hasVideo = stream.getVideoTracks().length > 0;
  return (
    <div
      className="absolute bottom-3 right-3 z-20 size-24 overflow-hidden rounded-full border-2 border-white/80 bg-slate-800 shadow-lg sm:size-32"
      title={name}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={local}
        data-stage="pip"
        data-name={name}
        data-user={userId}
        className={`size-full object-cover ${local ? "-scale-x-100" : ""} ${hasVideo ? "" : "invisible"}`}
      />
      {!hasVideo && (
        <span className="absolute inset-0 flex items-center justify-center text-2xl font-semibold text-slate-200">
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
    </div>
  );
}

export interface StagePerson {
  userId: string;
  stream: MediaStream;
  name: string;
  local?: boolean;
}

/**
 * The stage, filling the room's middle. Nobody presents: the presenter's camera fills it
 * ("speaker"), or everyone sending a picture sits side by side ("gallery", and always in a
 * breakout room without content). Someone presents: the content fills it and their camera is
 * a circle in the corner. `overlay` floats on top (reactions).
 */
export function Stage({
  content,
  presenter,
  people,
  empty,
  overlay,
}: {
  /** A shared screen (`stream`), or content drawn by the page itself (`node`: slides, a video, a text). */
  content: { stream: MediaStream | null; node?: ReactNode; label: string; waiting: string } | null;
  /** The presenter's camera: the circle while presenting, else the main picture. */
  presenter: StagePerson | null;
  /** Without content and presenter: everyone on stage, side by side. */
  people: StagePerson[];
  empty: ReactNode;
  overlay?: ReactNode;
}) {
  let picture: ReactNode;
  if (content) {
    picture = (
      <div className="relative size-full overflow-hidden rounded-2xl border border-[#e1e8f3] bg-white shadow-[0_4px_24px_rgba(26,56,101,0.10)]">
        {content.node ??
          (content.stream ? (
            <ContentView stream={content.stream} label={content.label} />
          ) : (
            <p className="flex size-full items-center justify-center text-sm text-[#5b6b84]">{content.waiting}</p>
          ))}
        {presenter && (
          <CameraCircle
            userId={presenter.userId}
            stream={presenter.stream}
            name={presenter.name}
            local={presenter.local}
          />
        )}
      </div>
    );
  } else if (presenter) {
    picture = (
      <VideoTile
        userId={presenter.userId}
        stream={presenter.stream}
        name={presenter.name}
        local={presenter.local}
        fill
      />
    );
  } else if (people.length > 0) {
    const cols =
      people.length > 6
        ? "sm:grid-cols-3 lg:grid-cols-4"
        : people.length > 2
          ? "sm:grid-cols-3"
          : people.length > 1
            ? "sm:grid-cols-2"
            : "";
    picture = (
      <div className={`grid h-full auto-rows-fr gap-3 ${cols}`}>
        {people.map((p) => (
          <VideoTile key={p.userId} userId={p.userId} stream={p.stream} name={p.name} local={p.local} fill />
        ))}
      </div>
    );
  } else {
    picture = (
      <div className="flex size-full items-center justify-center rounded-2xl bg-white px-4 text-center text-sm text-[#5b6b84] shadow-[0_4px_24px_rgba(26,56,101,0.08)]">
        {empty}
      </div>
    );
  }

  return (
    <div className="relative size-full min-h-0">
      {picture}
      {overlay}
    </div>
  );
}
