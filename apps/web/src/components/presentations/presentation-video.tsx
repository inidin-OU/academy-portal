"use client";

// A presentation as an avatar video (ADR 0171): the dialog's state and actions here; its parts, the jobs and the
// slide pictures in `presentation-video/`.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  estimateMinutes,
  type AgentStyle,
  type AiAvatar,
  type AvatarJobView,
  type DeckFrame,
  type VideoProvider,
} from "@academy/contracts";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { confirmCost } from "@/components/studio/ai-avatars";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ProxiedImage } from "@/components/signed-in-media";
import { Way, WAYS, DIALOG, SMALL, MAX_SLIDES, Slide, providerOf, Props } from "./presentation-video/common";
import {
  StartedView,
  WaysFieldset,
  SynthesiaSection,
  HeygenSection,
  ScriptsSection,
  AgentSection,
  DialogFooter,
} from "./presentation-video/parts";
import {
  blockedReason,
  jobName,
  jobOf,
  newBrief,
  pictureCount,
  slidesOf,
  type Brief,
  type JobParts,
  type Placement,
} from "./presentation-video/jobs";
import { stillsElement, takePicturesOf, type Drawing } from "./presentation-video/pictures";

/** PresentationVideoDialog's state and actions, in their original order. */
function useVideoDialog({ presentation, onClose }: Props) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [connected, setConnected] = useState<VideoProvider[] | null>(null);
  const [ways, setWays] = useState<Set<Way>>(new Set());
  const [title, setTitle] = useState(presentation.title);
  const [language, setLanguage] = useState<string>(locale);
  const all = useMemo<Slide[]>(() => slidesOf(presentation, t), [presentation, t]);
  const [scripts, setScripts] = useState<string[]>(() => all.map((s) => s.script));
  const slides = all.slice(0, MAX_SLIDES);
  // Synthesia
  const [synthAvatar, setSynthAvatar] = useState<AiAvatar | null>(null);
  const [synthVoice, setSynthVoice] = useState("");
  const [placement, setPlacement] = useState<Placement>({ style: "circular", align: "right", scale: 0.5 });
  const [test, setTest] = useState(true);
  // HeyGen (slides and agent)
  const [heyAvatar, setHeyAvatar] = useState<AiAvatar | null>(null);
  const [heyVoice, setHeyVoice] = useState("");
  const [presence, setPresence] = useState<"all" | "ends" | "voice">("ends");
  const [picking, setPicking] = useState<VideoProvider | null>(null);
  // Video Agent
  const [brief, setBrief] = useState<Brief>(newBrief);
  const [minutes, setMinutes] = useState("");
  const [prompt, setPrompt] = useState("");
  const [styles, setStyles] = useState<AgentStyle[]>([]);
  const [styleId, setStyleId] = useState("");
  const [brandKits, setBrandKits] = useState<{ id: string; name: string }[]>([]);
  const [brandKitId, setBrandKitId] = useState("");
  // Progress
  const [busy, setBusy] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<DeckFrame[] | null>(null);
  const pictures = useRef<string[]>([]);
  const drawn = useRef<{ resolve: () => void; reject: (e: unknown) => void } | null>(null);
  const [started, setStarted] = useState<AvatarJobView[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.aiProviders(session.token).then(
      (r) => {
        const on = r.providers.filter((p) => p.connected).map((p) => p.provider);
        setConnected(on);
        setWays(new Set(on.includes("synthesia") ? ["synthesia"] : on.includes("heygen") ? ["heygen"] : []));
        if (on.includes("heygen")) {
          api.aiAgentStyles(session.token).then(
            (s) => setStyles(s.styles),
            () => {},
          );
          api.aiBrandKits(session.token).then(
            (b) => setBrandKits(b.brandKits),
            () => {},
          );
        }
      },
      (e) => setError(errorText(e)),
    );
  }, [session, errorText]);

  const toggle = (w: Way, on: boolean) =>
    setWays((s) => {
      const next = new Set(s);
      if (on) next.add(w);
      else next.delete(w);
      return next;
    });
  const available = (w: Way) => connected?.includes(providerOf(w)) ?? false;
  const filled = slides.map((_, i) => (scripts[i] ?? "").trim());
  const missing = filled.flatMap((s, i) => (s ? [] : [i]));
  const slidesWay = ways.has("synthesia") || ways.has("heygen");
  const agentNeedsPictures = ways.has("agent") && brief.withSlides;
  const pdfMaterial = presentation.kind === "pdf" && presentation.hasFile;

  async function suggest() {
    if (!session || !missing.length) return;
    setBusy(t("studio.presentations.video.suggesting"));
    setError(null);
    try {
      const r = await api.slideScripts(session.token, presentation.id, { language, slides: missing.slice(0, 50) });
      setScripts((all) => {
        const next = [...all];
        for (const s of r.scripts) next[s.slide] = s.script;
        return next;
      });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function writePrompt() {
    if (!session) return;
    setBusy(t("studio.presentations.video.writingPrompt"));
    setError(null);
    try {
      const r = await api.presentationVideoPrompt(session.token, presentation.id, {
        ...brief,
        language,
        ...(Number(minutes) > 0 ? { minutes: Number(minutes) } : {}),
        scripts: all.map((_, i) => scripts[i] ?? ""),
      });
      setPrompt(r.prompt);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const draw: Drawing = { session, presentation, t, slides, pictures, drawn, drawing, setBusy, setDrawing };
  /** Draws and uploads a picture of every slide (or the first `count`); their names in order. */
  const takePictures = (count: number) => takePicturesOf(count, draw);

  async function start() {
    if (!session) return;
    setError(null);
    const chosen = WAYS.filter((w) => ways.has(w) && available(w));
    if (!chosen.length) return;
    const blocked = blockedReason(t, { ways, slidesWay, missing, synthAvatar, heyAvatar, heyVoice, presence, prompt });
    if (blocked) return setError(blocked);
    const spoken = estimateMinutes(filled);
    const paid = chosen.filter((w) => !(w === "synthesia" && test));
    for (const w of paid)
      if (!(await confirmCost(t, providerOf(w), w === "agent" ? Number(minutes) || null : spoken))) return;

    try {
      const count = pictureCount(slidesWay, agentNeedsPictures, slides.length);
      const names = count ? await takePictures(count) : [];
      setBusy(t("studio.presentations.video.starting"));
      const named = jobName(t, title, chosen.length > 1);
      const parts: JobParts = {
        named,
        language,
        presentationId: presentation.id,
        pdfMaterial,
        names,
        slides,
        filled,
        prompt,
        brief,
        styleId,
        brandKitId,
        synthAvatar,
        synthVoice,
        heyAvatar,
        heyVoice,
        placement,
        presence,
        test,
      };
      const jobs: AvatarJobView[] = [];
      for (const w of chosen) jobs.push((await api.createAiVideoJob(session.token, jobOf(w, parts))).job);
      setStarted(jobs);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
      setDrawing(null);
    }
  }

  const pickAvatar = (a: AiAvatar) => {
    if (picking === "synthesia") setSynthAvatar(a);
    else {
      setHeyAvatar(a);
      if (!heyVoice && a.defaultVoiceId) setHeyVoice(a.defaultVoiceId);
    }
    setPicking(null);
  };

  const AvatarChoice = ({ provider, avatar }: { provider: VideoProvider; avatar: AiAvatar | null }) => (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {avatar?.imageUrl && <ProxiedImage src={avatar.imageUrl} className="size-8 rounded-full object-cover" />}
      <span>{avatar ? avatar.name : t("studio.presentations.video.noAvatar")}</span>
      <Button
        type="button"
        variant="secondary"
        className={SMALL}
        onClick={() => setPicking(picking === provider ? null : provider)}
      >
        {avatar ? t("studio.ai.changeAvatar") : t("studio.ai.chooseAvatar")}
      </Button>
    </div>
  );

  /** The slides being drawn out of sight, each handed over as a picture. */
  const stills = stillsElement(draw);

  return {
    presentation,
    onClose,
    connected,
    setConnected,
    ways,
    setWays,
    title,
    setTitle,
    language,
    setLanguage,
    scripts,
    setScripts,
    synthAvatar,
    setSynthAvatar,
    synthVoice,
    setSynthVoice,
    placement,
    setPlacement,
    test,
    setTest,
    heyAvatar,
    setHeyAvatar,
    heyVoice,
    setHeyVoice,
    presence,
    setPresence,
    picking,
    setPicking,
    brief,
    setBrief,
    minutes,
    setMinutes,
    prompt,
    setPrompt,
    styles,
    setStyles,
    styleId,
    setStyleId,
    brandKits,
    setBrandKits,
    brandKitId,
    setBrandKitId,
    busy,
    setBusy,
    drawing,
    setDrawing,
    started,
    setStarted,
    error,
    setError,
    errorText,
    all,
    slides,
    pictures,
    drawn,
    toggle,
    available,
    filled,
    missing,
    slidesWay,
    agentNeedsPictures,
    pdfMaterial,
    suggest,
    writePrompt,
    takePictures,
    start,
    pickAvatar,
    AvatarChoice,
    session,
    t,
    locale,
    stills,
  };
}

/** All the dialog's state and actions, as its parts get them. */
export type View = ReturnType<typeof useVideoDialog>;

/** Editor and PDF presentations: "Make a video" with Synthesia and/or HeyGen. */
export function PresentationVideoDialog(props: Props) {
  const v = useVideoDialog(props);
  const {
    onClose,
    stills,
    connected,
    ways,
    title,
    setTitle,
    language,
    setLanguage,
    brief,
    busy,
    started,
    error,
    slidesWay,
    t,
  } = v;
  return (
    <div
      className={DIALOG}
      role="dialog"
      aria-modal
      aria-label={t("studio.presentations.video.title")}
      onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col gap-3 overflow-hidden rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold">{t("studio.presentations.video.title")}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {t("studio.presentations.video.intro")}{" "}
            <Link href="/help#synthesia-web" target="_blank" className="underline">
              {t("studio.presentations.video.selfHelp")}
            </Link>
          </p>
        </div>
        {started.length > 0 ? (
          <StartedView v={v} />
        ) : connected === null ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : connected.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">{t("studio.presentations.video.notConnected")}</p>
        ) : (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            <WaysFieldset v={v} />

            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
              <Field label={t("studio.ai.videoTitle")}>
                <Input maxLength={180} value={title} onChange={(e) => setTitle(e.target.value)} />
              </Field>
              <Field label={t("studio.presentations.video.language")}>
                <Input maxLength={8} value={language} onChange={(e) => setLanguage(e.target.value)} />
              </Field>
            </div>

            {ways.has("synthesia") && <SynthesiaSection v={v} />}

            {(ways.has("heygen") || ways.has("agent")) && <HeygenSection v={v} />}

            {(slidesWay || (ways.has("agent") && brief.useScripts)) && <ScriptsSection v={v} />}

            {ways.has("agent") && <AgentSection v={v} />}
            <p className="text-xs text-slate-500">{t("studio.ai.disclosure")}</p>
          </div>
        )}
        <ErrorText error={error} />
        {busy && (
          <p className="text-sm text-slate-500" role="status">
            {busy}
          </p>
        )}
        {started.length === 0 && connected && connected.length > 0 && <DialogFooter v={v} />}
      </div>
      {stills}
    </div>
  );
}
