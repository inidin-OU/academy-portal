"use client";

/**
 * The presenter dialog's two sections: choosing the avatar, and the settings of how it presents.
 * Markup only: the form and the avatar list stay with PresenterDialog, which passes them in.
 */

import type { AiAvatar, DeckPresenter } from "@academy/contracts";
import { Button, Field, Input, Select } from "@/components/ui";
import { blockedByConsent } from "@/components/likeness-consents";
import { useI18n } from "@/lib/i18n";
import { ProxiedImage } from "@/components/signed-in-media";
import { Silhouette } from "./avatar";
import { LANGUAGES, minutes } from "./common";

/** The avatars to choose from and what choosing does, owned by PresenterDialog. */
export interface AvatarChoiceProps {
  avatars: AiAvatar[];
  /** Whether only the organisation's own avatars are listed. */
  own: boolean;
  onOwn: (own: boolean) => void;
  /** The chosen avatar's id. */
  selected: string;
  onPick: (avatar: AiAvatar) => void;
  /** The mark under an avatar its likeness consent blocks, or null. */
  consentMark: (avatar: AiAvatar) => string | null;
  /** The token of the next page of avatars, or null when all are listed. */
  more: string | null;
  onMore: (token: string) => void;
}

/** The avatar grid with its "own avatars only" switch and the button for more. */
export function AvatarChoice({ avatars, own, onOwn, selected, onPick, consentMark, more, onMore }: AvatarChoiceProps) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{t("studio.presentations.presenter.avatar")}</span>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            checked={own}
            onChange={(e) => onOwn(e.target.checked)}
          />
          {t("studio.presentations.presenter.ownAvatars")}
        </label>
      </div>
      {avatars.length === 0 ? (
        <p className="text-xs text-slate-500">{t("studio.presentations.presenter.noAvatars")}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {avatars.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => onPick(a)}
                aria-pressed={selected === a.id}
                disabled={blockedByConsent(a)}
                title={blockedByConsent(a) ? t("likeness.blockedHint") : undefined}
                className={`w-full overflow-hidden rounded-xl text-left ring-1 disabled:cursor-not-allowed disabled:opacity-60 ring-slate-200 hover:ring-2 hover:ring-sky-400 dark:ring-slate-700 ${selected === a.id ? "ring-2 ring-teal-500" : ""}`}
              >
                <span className="block aspect-square bg-gradient-to-br from-sky-100 to-violet-200">
                  {a.imageUrl ? (
                    <ProxiedImage
                      src={a.imageUrl}
                      lazy
                      className="size-full max-w-none object-cover"
                      fallback={<Silhouette />}
                    />
                  ) : (
                    <Silhouette />
                  )}
                </span>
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
      )}
      {more && (
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => onMore(more)}>
          {t("studio.presentations.presenter.moreAvatars")}
        </Button>
      )}
    </div>
  );
}

/** The form's settings and how they change, owned by PresenterDialog. */
export interface PresenterSettingsProps {
  form: DeckPresenter;
  set: (patch: Partial<DeckPresenter>) => void;
  /** Whether every slide of the path gets a place for the presenter. */
  everywhere: boolean;
  onEverywhere: (everywhere: boolean) => void;
}

/** Language, session and daily minutes, and the switches for how the presenter presents. */
export function PresenterSettings({ form, set, everywhere, onEverywhere }: PresenterSettingsProps) {
  const { t } = useI18n();
  return (
    <>
      {/* LiveAvatar's voices aren't used (LITE mode, ADR 0335): the voice is the speech-to-speech AI's. */}
      <p className="text-xs text-slate-500">{t("studio.presentations.presenter.voiceHint")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("studio.presentations.presenter.language")}>
          <Select value={form.language} onChange={(e) => set({ language: e.target.value })}>
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l.toUpperCase()}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("studio.presentations.presenter.sessionMinutes")}>
          <Input
            type="number"
            min={1}
            max={30}
            value={form.maxSessionMinutes}
            onChange={(e) => set({ maxSessionMinutes: minutes(e.target.value, 30) })}
          />
        </Field>
        <Field label={t("studio.presentations.presenter.dailyMinutes")}>
          <Input
            type="number"
            min={1}
            max={240}
            value={form.dailyMinutes}
            onChange={(e) => set({ dailyMinutes: minutes(e.target.value, 240) })}
          />
        </Field>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-brand-600"
          checked={form.autoAdvance}
          onChange={(e) => set({ autoAdvance: e.target.checked })}
        />
        <span>
          {t("studio.presentations.presenter.autoAdvance")}
          <span className="block text-xs text-slate-500">{t("studio.presentations.presenter.autoAdvanceHint")}</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-brand-600"
          checked={form.questions}
          onChange={(e) => set({ questions: e.target.checked })}
        />
        <span>
          {t("studio.presentations.presenter.questions")}
          <span className="block text-xs text-slate-500">{t("studio.presentations.presenter.questionsHint")}</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-brand-600"
          checked={everywhere}
          onChange={(e) => onEverywhere(e.target.checked)}
        />
        <span>{t("studio.presentations.presenter.everywhere")}</span>
      </label>
      <p className="text-xs text-slate-500">{t("studio.presentations.presenter.costHint")}</p>
    </>
  );
}
