"use client";

/** PresentationVideoDialog's parts. */

import Link from "next/link";
import { estimateMinutes } from "@academy/contracts";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { AvatarPicker, VoiceSelect } from "@/components/studio/ai-avatars";
import { WAYS, SMALL, MAX_SLIDES, MAX_AGENT_FILES } from "./common";
import type { View } from "../presentation-video";

/** The videos that were started, and where to find them. */
export function StartedView({ v }: { v: View }) {
  const { onClose, started, t } = v;
  return (
    <>
      <div className="space-y-3 text-sm">
        <p className="text-green-700 dark:text-green-400" role="status">
          {t("studio.presentations.video.started", { count: started.length })}
        </p>
        <ul className="list-disc pl-5">
          {started.map((j) => (
            <li key={j.id}>{j.title}</li>
          ))}
        </ul>
        {started.length > 1 && <p className="text-xs text-slate-500">{t("studio.presentations.video.compareHint")}</p>}
        <div className="flex gap-2">
          <Link
            href="/studio#avatars"
            className="inline-flex rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
          >
            {t("studio.presentations.video.toStudio")}
          </Link>
          <Button variant="secondary" className={SMALL} onClick={onClose}>
            {t("common.close")}
          </Button>
        </div>
      </div>
    </>
  );
}

/** Which ways to make the video, one or several to compare. */
export function WaysFieldset({ v }: { v: View }) {
  const { ways, toggle, available, t } = v;
  return (
    <>
      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-sm font-medium">{t("studio.presentations.video.waysLabel")}</legend>
        {WAYS.filter(available).map((w) => (
          <label key={w} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-brand-600"
              checked={ways.has(w)}
              onChange={(e) => toggle(w, e.target.checked)}
            />
            <span>
              {t(`studio.presentations.video.ways.${w}`)}
              <span className="block text-xs text-slate-500">{t(`studio.presentations.video.waysHint.${w}`)}</span>
            </span>
          </label>
        ))}
        {ways.size > 1 && (
          <p className="text-xs text-violet-700 dark:text-violet-300">{t("studio.presentations.video.compare")}</p>
        )}
      </fieldset>
    </>
  );
}

/** Synthesia: the avatar, its voice, where it stands, and a test video. */
export function SynthesiaSection({ v }: { v: View }) {
  const {
    synthAvatar,
    synthVoice,
    setSynthVoice,
    placement,
    setPlacement,
    test,
    setTest,
    picking,
    setPicking,
    pickAvatar,
    AvatarChoice,
    t,
  } = v;
  return (
    <>
      <section className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
        <h3 className="text-sm font-semibold">{t("studio.presentations.video.ways.synthesia")}</h3>
        <AvatarChoice provider="synthesia" avatar={synthAvatar} />
        {picking === "synthesia" && (
          <AvatarPicker provider="synthesia" onPick={pickAvatar} onClose={() => setPicking(null)} />
        )}
        <VoiceSelect provider="synthesia" value={synthVoice} onChange={setSynthVoice} />
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label={t("studio.presentations.video.shape")}>
            <Select
              value={placement.style}
              onChange={(e) => setPlacement((p) => ({ ...p, style: e.target.value as "circular" | "rectangular" }))}
            >
              <option value="circular">{t("studio.presentations.video.circular")}</option>
              <option value="rectangular">{t("studio.presentations.video.rectangular")}</option>
            </Select>
          </Field>
          <Field label={t("studio.presentations.video.side")}>
            <Select
              value={placement.align}
              onChange={(e) => setPlacement((p) => ({ ...p, align: e.target.value as "left" | "center" | "right" }))}
            >
              <option value="right">{t("studio.presentations.video.right")}</option>
              <option value="left">{t("studio.presentations.video.left")}</option>
              <option value="center">{t("studio.presentations.video.center")}</option>
            </Select>
          </Field>
          <Field label={t("studio.presentations.video.size")}>
            <Select
              value={String(placement.scale)}
              onChange={(e) => setPlacement((p) => ({ ...p, scale: Number(e.target.value) }))}
            >
              <option value="0.35">{t("studio.presentations.video.small")}</option>
              <option value="0.5">{t("studio.presentations.video.medium")}</option>
              <option value="0.75">{t("studio.presentations.video.large")}</option>
            </Select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            checked={test}
            onChange={(e) => setTest(e.target.checked)}
          />
          {t("studio.presentations.video.test")}
        </label>
      </section>
    </>
  );
}

/** HeyGen: the avatar, its voice and when it shows. */
export function HeygenSection({ v }: { v: View }) {
  const {
    ways,
    heyAvatar,
    heyVoice,
    setHeyVoice,
    presence,
    setPresence,
    picking,
    setPicking,
    pickAvatar,
    AvatarChoice,
    t,
  } = v;
  return (
    <>
      <section className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
        <h3 className="text-sm font-semibold">{t("studio.presentations.video.heygenAvatar")}</h3>
        {ways.has("agent") && !ways.has("heygen") && (
          <p className="text-xs text-slate-500">{t("studio.presentations.video.agentAvatarHint")}</p>
        )}
        <AvatarChoice provider="heygen" avatar={heyAvatar} />
        {picking === "heygen" && (
          <AvatarPicker provider="heygen" onPick={pickAvatar} onClose={() => setPicking(null)} />
        )}
        <VoiceSelect provider="heygen" value={heyVoice} onChange={setHeyVoice} />
        {ways.has("heygen") && (
          <Field label={t("studio.presentations.video.presence")} hint={t("studio.presentations.video.presenceHint")}>
            <Select value={presence} onChange={(e) => setPresence(e.target.value as typeof presence)}>
              <option value="ends">{t("studio.presentations.video.presenceEnds")}</option>
              <option value="all">{t("studio.presentations.video.presenceAll")}</option>
              <option value="voice">{t("studio.presentations.video.presenceVoice")}</option>
            </Select>
          </Field>
        )}
      </section>
    </>
  );
}

/** What the avatar says on each slide, with suggestions for the empty ones. */
export function ScriptsSection({ v }: { v: View }) {
  const { scripts, setScripts, busy, all, slides, filled, missing, suggest, t } = v;
  return (
    <>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t("studio.presentations.video.texts")}</h3>
          <span className="text-xs text-slate-500">
            {t("studio.presentations.video.estimate", {
              minutes: Math.max(1, Math.round(estimateMinutes(filled.filter(Boolean)))),
            })}
          </span>
        </div>
        {all.length > MAX_SLIDES && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {t("studio.presentations.video.tooMany", { max: MAX_SLIDES, count: all.length })}
          </p>
        )}
        {missing.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {t("studio.presentations.video.missing", { count: missing.length })}
            <Button
              type="button"
              variant="secondary"
              className={SMALL}
              disabled={busy !== null}
              onClick={() => void suggest()}
            >
              {t("studio.presentations.video.suggest")}
            </Button>
          </div>
        )}
        <ol className="space-y-2">
          {slides.map((s, i) => (
            <li key={i} className="space-y-1">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                {i + 1}. {s.title || t("studio.presentations.video.untitled")}
              </span>
              <Textarea
                rows={2}
                maxLength={5000}
                value={scripts[i] ?? ""}
                onChange={(e) => setScripts((all) => Object.assign([...all], { [i]: e.target.value }))}
              />
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

/** HeyGen's Video Agent: the brief, the prompt written from it, its style and brand kit. */
export function AgentSection({ v }: { v: View }) {
  const {
    brief,
    setBrief,
    minutes,
    setMinutes,
    prompt,
    setPrompt,
    styles,
    styleId,
    setStyleId,
    brandKits,
    brandKitId,
    setBrandKitId,
    busy,
    writePrompt,
    t,
  } = v;
  return (
    <>
      <section className="space-y-3 rounded-xl bg-violet-50/70 p-3 dark:bg-violet-950/20">
        <h3 className="text-sm font-semibold">{t("studio.presentations.video.ways.agent")}</h3>
        <p className="text-xs text-slate-500">{t("studio.presentations.video.agentIntro")}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label={t("studio.presentations.video.audience")}>
            <Input
              maxLength={300}
              value={brief.audience}
              onChange={(e) => setBrief((b) => ({ ...b, audience: e.target.value }))}
              placeholder={t("studio.presentations.video.audiencePlaceholder")}
            />
          </Field>
          <Field label={t("studio.presentations.video.goal")}>
            <Input
              maxLength={500}
              value={brief.goal}
              onChange={(e) => setBrief((b) => ({ ...b, goal: e.target.value }))}
              placeholder={t("studio.presentations.video.goalPlaceholder")}
            />
          </Field>
          <Field label={t("studio.presentations.video.tone")}>
            <Select
              value={brief.tone}
              onChange={(e) => setBrief((b) => ({ ...b, tone: e.target.value as typeof b.tone }))}
            >
              {(["professional", "friendly", "energetic", "calm"] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`studio.presentations.video.tones.${x}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("studio.presentations.video.minutes")} hint={t("studio.presentations.video.minutesHint")}>
            <Input
              type="number"
              min={0.25}
              max={30}
              step={0.25}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </Field>
          <Field label={t("studio.ai.orientation")}>
            <Select
              value={brief.orientation}
              onChange={(e) => setBrief((b) => ({ ...b, orientation: e.target.value as "landscape" | "portrait" }))}
            >
              <option value="landscape">{t("studio.ai.landscape")}</option>
              <option value="portrait">{t("studio.ai.portrait")}</option>
            </Select>
          </Field>
          <Field label={t("studio.presentations.video.callToAction")}>
            <Input
              maxLength={300}
              value={brief.callToAction}
              onChange={(e) => setBrief((b) => ({ ...b, callToAction: e.target.value }))}
            />
          </Field>
          {styles.length > 0 && (
            <Field label={t("studio.presentations.video.style")}>
              <Select value={styleId} onChange={(e) => setStyleId(e.target.value)}>
                <option value="">{t("studio.presentations.video.styleFromPrompt")}</option>
                {styles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {brandKits.length > 0 && (
            <Field label={t("studio.presentations.video.brandKit")}>
              <Select value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)}>
                <option value="">{t("studio.presentations.video.noBrandKit")}</option>
                {brandKits.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {(
          [
            ["withSlides", "withSlides"],
            ["useScripts", "useScripts"],
            ["describeStyle", "describeStyle"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-brand-600"
              checked={brief[key]}
              onChange={(e) => setBrief((b) => ({ ...b, [key]: e.target.checked }))}
            />
            <span>
              {t(`studio.presentations.video.${label}`)}
              <span className="block text-xs text-slate-500">
                {t(`studio.presentations.video.${label}Hint`, { max: MAX_AGENT_FILES })}
              </span>
            </span>
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className={SMALL}
            disabled={busy !== null}
            onClick={() => void writePrompt()}
          >
            {prompt ? t("studio.presentations.video.rewritePrompt") : t("studio.presentations.video.writePrompt")}
          </Button>
          {prompt && (
            <span className="text-xs text-slate-500 tabular-nums">
              {t("studio.presentations.video.promptLength", { n: prompt.length, max: 10000 })}
            </span>
          )}
        </div>
        {prompt && (
          <Field label={t("studio.presentations.video.prompt")} hint={t("studio.presentations.video.promptHint")}>
            <Textarea
              rows={12}
              maxLength={10000}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="font-mono text-xs"
            />
          </Field>
        )}
      </section>
    </>
  );
}

/** Cancel, and start the chosen ways. */
export function DialogFooter({ v }: { v: View }) {
  const { onClose, ways, title, busy, available, start, t } = v;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1" />
        <Button variant="secondary" onClick={onClose} disabled={busy !== null}>
          {t("common.cancel")}
        </Button>
        <Button onClick={() => void start()} disabled={busy !== null || ![...ways].some(available) || !title.trim()}>
          {ways.size > 1
            ? t("studio.presentations.video.startAll", { count: ways.size })
            : t("studio.presentations.video.start")}
        </Button>
      </div>
    </>
  );
}
