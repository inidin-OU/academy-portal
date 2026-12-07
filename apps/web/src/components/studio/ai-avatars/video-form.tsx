"use client";

/** A video from an avatar, scene by scene. */

import { useState, type FormEvent } from "react";
import { estimateMinutes, type AvatarJobView, type VideoProvider } from "@academy/contracts";
import { AiNotConnected } from "@/components/ai-not-connected";
import { Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useFeatures } from "@/lib/features";
import { ProxiedImage } from "@/components/signed-in-media";
import { SMALL, Scene, newScene, confirmCost } from "./common";
import { AvatarPicker, VoiceSelect } from "./pickers";
import { ScriptFromCourse } from "./script-from-course";

/** An avatar video from one or more scenes. */
export function VideoForm({
  provider,
  onCreated,
}: {
  provider: VideoProvider;
  onCreated: (job: AvatarJobView) => void;
}) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [title, setTitle] = useState("");
  const [scenes, setScenes] = useState<Scene[]>(() => [newScene()]);
  const [picking, setPicking] = useState<number | null>(null);
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1" | "4:5">("16:9");
  const [resolution, setResolution] = useState<"720p" | "1080p" | "4k">("1080p");
  const [burnCaptions, setBurnCaptions] = useState(false);
  const [test, setTest] = useState(provider === "synthesia");
  const [showScript, setShowScript] = useState(false);
  // Scripts are written by the organisation's language model.
  const features = useFeatures();
  const languageModel = features?.languageModel === true;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (key: number, patch: Partial<Scene>) =>
    setScenes((all) => all.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const move = (i: number, by: number) =>
    setScenes((all) => {
      const next = [...all];
      const [s] = next.splice(i, 1);
      next.splice(i + by, 0, s!);
      return next;
    });
  const minutes = estimateMinutes(scenes.map((s) => s.script));
  const ready = title.trim() && scenes.every((s) => s.avatar && s.script.trim());

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session || !ready || !(await confirmCost(t, provider, minutes, provider === "synthesia" && test))) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.createAiVideoJob(session.token, {
        kind: "video",
        provider,
        title: title.trim(),
        language: locale,
        aspectRatio,
        resolution,
        burnCaptions,
        test: provider === "synthesia" && test,
        scenes: scenes.map((s) => ({
          avatarId: s.avatar!.id,
          script: s.script.trim(),
          ...(s.voiceId.trim() ? { voiceId: s.voiceId.trim() } : {}),
          ...(s.background ? { background: s.background } : {}),
        })),
      });
      setTitle("");
      setScenes([newScene(scenes[0]?.avatar ?? null, scenes[0]?.voiceId ?? "")]);
      onCreated(job);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={t("studio.ai.videoTitle")}>
        <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          className={SMALL}
          disabled={!languageModel}
          onClick={() => setShowScript((v) => !v)}
        >
          {t("studio.ai.scriptFromCourse")}
        </Button>
        {features && !languageModel && <AiNotConnected className="text-xs" />}
      </div>
      {showScript && languageModel && (
        <ScriptFromCourse
          scenes={scenes.length}
          onScript={(scripts) => {
            setScenes((all) =>
              scripts.map((script, i) => ({
                ...(all[i] ?? newScene(all[0]?.avatar ?? null, all[0]?.voiceId ?? "")),
                script,
              })),
            );
            setShowScript(false);
          }}
        />
      )}
      <ol className="space-y-3">
        {scenes.map((s, i) => (
          <li key={s.key}>
            <Card className="space-y-3 p-4 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">{t("studio.ai.scene", { n: i + 1 })}</p>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    className={SMALL}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    aria-label={t("studio.ai.moveUp")}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className={SMALL}
                    disabled={i === scenes.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={t("studio.ai.moveDown")}
                  >
                    ↓
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className={`${SMALL} text-red-600`}
                    disabled={scenes.length === 1}
                    onClick={() => setScenes((all) => all.filter((x) => x.key !== s.key))}
                  >
                    {t("studio.ai.removeScene")}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {s.avatar?.imageUrl && (
                  <ProxiedImage src={s.avatar.imageUrl} className="h-14 w-14 rounded-lg object-cover" />
                )}
                <span className="text-sm">{s.avatar ? s.avatar.name : t("studio.ai.noAvatar")}</span>
                <Button
                  type="button"
                  variant="secondary"
                  className={SMALL}
                  onClick={() => setPicking(picking === s.key ? null : s.key)}
                >
                  {s.avatar ? t("studio.ai.changeAvatar") : t("studio.ai.chooseAvatar")}
                </Button>
              </div>
              {picking === s.key && (
                <AvatarPicker
                  provider={provider}
                  onClose={() => setPicking(null)}
                  onPick={(a) => {
                    update(s.key, { avatar: a, voiceId: s.voiceId || a.defaultVoiceId || "" });
                    setPicking(null);
                  }}
                />
              )}
              <VoiceSelect provider={provider} value={s.voiceId} onChange={(voiceId) => update(s.key, { voiceId })} />
              <Field
                label={t("studio.ai.script")}
                hint={t("studio.ai.scriptHint", { minutes: estimateMinutes([s.script]).toFixed(1) })}
              >
                <Textarea
                  required
                  rows={5}
                  maxLength={5000}
                  value={s.script}
                  onChange={(e) => update(s.key, { script: e.target.value })}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(s.background)}
                  onChange={(e) => update(s.key, { background: e.target.checked ? "#ffffff" : "" })}
                />
                {t("studio.ai.background")}
                {s.background && (
                  <input
                    type="color"
                    value={s.background}
                    onChange={(e) => update(s.key, { background: e.target.value })}
                    aria-label={t("studio.ai.background")}
                  />
                )}
              </label>
            </Card>
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="secondary"
        disabled={scenes.length >= 50}
        onClick={() => setScenes((all) => [...all, newScene(all.at(-1)?.avatar ?? null, all.at(-1)?.voiceId ?? "")])}
      >
        {t("studio.ai.addScene")}
      </Button>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("studio.ai.aspectRatio")}>
          <Select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}>
            {(["16:9", "9:16", "1:1", "4:5"] as const).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("studio.ai.resolution")}>
          <Select value={resolution} onChange={(e) => setResolution(e.target.value as typeof resolution)}>
            {(["720p", "1080p", "4k"] as const).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
        <div className="space-y-2 pt-6 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={burnCaptions} onChange={(e) => setBurnCaptions(e.target.checked)} />
            {t("studio.ai.burnCaptions")}
          </label>
          {provider === "synthesia" && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />
              {t("studio.ai.testVideo")}
            </label>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !ready}>
          {busy ? t("studio.ai.starting") : t("studio.ai.make")}
        </Button>
        <span className="text-xs text-slate-500">{t("studio.ai.estimate", { minutes: minutes.toFixed(1) })}</span>
      </div>
      <ErrorText error={error} />
    </form>
  );
}
