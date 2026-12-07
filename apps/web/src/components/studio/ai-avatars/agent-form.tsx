"use client";

/** A live agent: an avatar who talks with the learner. */

import { useEffect, useState, type FormEvent } from "react";
import { type AgentStyle, type AiAvatar, type AvatarJobView, type PresentationSummary } from "@academy/contracts";
import { Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { SMALL, confirmCost } from "./common";
import { AvatarPicker } from "./pickers";

/** HeyGen's Video Agent: a whole video from a prompt, with PDF presentations as material. */
export function AgentForm({ onCreated }: { onCreated: (job: AvatarJobView) => void }) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [orientation, setOrientation] = useState<"landscape" | "portrait">("landscape");
  const [avatar, setAvatar] = useState<AiAvatar | null>(null);
  const [picking, setPicking] = useState(false);
  const [presentations, setPresentations] = useState<PresentationSummary[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [styles, setStyles] = useState<AgentStyle[]>([]);
  const [styleId, setStyleId] = useState("");
  const [brandKits, setBrandKits] = useState<{ id: string; name: string }[]>([]);
  const [brandKitId, setBrandKitId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.presentations(session.token).then(
      (r) => setPresentations(r.presentations.filter((p) => p.hasFile)),
      () => {},
    );
    api.aiAgentStyles(session.token).then(
      (r) => setStyles(r.styles),
      () => {},
    );
    api.aiBrandKits(session.token).then(
      (r) => setBrandKits(r.brandKits),
      () => {},
    );
  }, [session]);

  /** A full brief from the first chosen presentation (its pages as the script outline), to change before sending. */
  async function draftFromPresentation() {
    const first = [...chosen][0];
    if (!session || !first) return;
    setError(null);
    try {
      const r = await api.presentationVideoPrompt(session.token, first, {
        language: locale,
        orientation,
        withSlides: false,
        useScripts: false,
      });
      setPrompt(r.prompt);
      if (!title.trim()) setTitle(presentations.find((p) => p.id === first)?.title ?? "");
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session || !(await confirmCost(t, "heygen", null))) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.createAiVideoJob(session.token, {
        kind: "agent",
        provider: "heygen",
        title: title.trim(),
        language: locale,
        prompt: prompt.trim(),
        orientation,
        presentationIds: [...chosen],
        ...(avatar ? { avatarId: avatar.id } : {}),
        ...(styleId ? { styleId } : {}),
        ...(brandKitId ? { brandKitId } : {}),
      });
      onCreated(job);
      setTitle("");
      setPrompt("");
      setChosen(new Set());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-slate-500">{t("studio.ai.agentIntro")}</p>
      <Field label={t("studio.ai.videoTitle")}>
        <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t("studio.ai.agentPrompt")}>
        <Textarea
          required
          rows={6}
          maxLength={10000}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t("studio.ai.agentPromptPlaceholder")}
        />
      </Field>
      {presentations.length > 0 && (
        <fieldset className="space-y-1 text-sm">
          <legend className="mb-1 font-medium">{t("studio.ai.agentMaterial")}</legend>
          {presentations.map((p) => (
            <label key={p.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={chosen.has(p.id)}
                disabled={!chosen.has(p.id) && chosen.size >= 20}
                onChange={(e) =>
                  setChosen((s) => {
                    const next = new Set(s);
                    if (e.target.checked) next.add(p.id);
                    else next.delete(p.id);
                    return next;
                  })
                }
              />
              {p.title}
            </label>
          ))}
          {chosen.size > 0 && (
            <Button
              type="button"
              variant="secondary"
              className={`${SMALL} mt-1`}
              onClick={() => void draftFromPresentation()}
            >
              {t("studio.ai.agentDraft")}
            </Button>
          )}
        </fieldset>
      )}
      {(styles.length > 0 || brandKits.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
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
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("studio.ai.orientation")}>
          <Select value={orientation} onChange={(e) => setOrientation(e.target.value as typeof orientation)}>
            <option value="landscape">{t("studio.ai.landscape")}</option>
            <option value="portrait">{t("studio.ai.portrait")}</option>
          </Select>
        </Field>
        <span className="text-sm">{avatar ? avatar.name : t("studio.ai.agentAnyAvatar")}</span>
        <Button type="button" variant="secondary" className={SMALL} onClick={() => setPicking((v) => !v)}>
          {avatar ? t("studio.ai.changeAvatar") : t("studio.ai.chooseAvatar")}
        </Button>
        {avatar && (
          <Button type="button" variant="ghost" className={SMALL} onClick={() => setAvatar(null)}>
            {t("studio.ai.agentAnyAvatar")}
          </Button>
        )}
      </div>
      {picking && (
        <AvatarPicker
          provider="heygen"
          onClose={() => setPicking(false)}
          onPick={(a) => {
            setAvatar(a);
            setPicking(false);
          }}
        />
      )}
      <Button type="submit" disabled={busy || !title.trim() || !prompt.trim()}>
        {busy ? t("studio.ai.starting") : t("studio.ai.make")}
      </Button>
      <ErrorText error={error} />
    </form>
  );
}
