"use client";

/** The mascot page's speech part: each speech loop, replaced from its folder or removed. */
import type { OrganisationMascotView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { FolderPicker, Section, speechBody, speechFiles } from "@/components/organisation/mascot-folder";
import { K, type PartProps } from "./common";

/** The speech loops: what each has, replaced from its folder, or removed. */
export function Speech({ view, token, lang, edit, adds, rights, busy, act }: PartProps) {
  const { t } = useI18n();
  const loops = new Map((view.live?.preview.speech ?? []).map((l) => [l.variant, l]));
  const blockedLoops = new Set(view.blocks.filter((b) => b.part === "speech").map((b) => b.key));
  const replace = (variant: string, list: File[]) =>
    act(async () => {
      if (!rights) throw Object.assign(new Error(t(`${K}.rights.needed`)), { code: "mascot_rights_unconfirmed" });
      const files = speechFiles(list);
      if (!files) throw Object.assign(new Error(t(`${K}.folder.skippedSpeech`)), { code: "mascot_speech_invalid" });
      const body = await speechBody(files);
      if (!body) throw Object.assign(new Error(t(`${K}.folder.badTiming`)), { code: "mascot_speech_invalid" });
      return (await api.uploadOrganisationMascotSpeech(token, variant, body)) as OrganisationMascotView;
    });
  return (
    <Section title={t(`${K}.speech.title`)} intro={adds ? t(`${K}.speech.hint`) : undefined}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">
        {view.registry.speech.map((variant) => {
          const loop = loops.get(variant);
          return (
            <li
              key={variant}
              className="flex flex-col gap-1 rounded-lg border border-slate-200 p-2 text-center text-xs dark:border-slate-700"
            >
              <code className="block text-slate-500">{variant}</code>
              {blockedLoops.has(variant) && (
                <span className="font-medium text-amber-700 dark:text-amber-300">{t(`${K}.speech.blocked`)}</span>
              )}
              <span className="text-slate-500">
                {loop
                  ? t(`${K}.speech.frames`, {
                      frames: loop.frames.length,
                      ms: loop.frames.reduce((s, f) => s + f[0], 0),
                      size: loop.size,
                    })
                  : t(`${K}.speech.empty`)}
              </span>
              {edit && (
                <span className="flex flex-wrap justify-center gap-1">
                  {adds && (
                    <FolderPicker
                      label={t(`${K}.slots.replace`)}
                      disabled={busy || !rights}
                      onPick={(l) => void replace(variant, l)}
                    />
                  )}
                  {loop && (
                    <button
                      type="button"
                      className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
                      disabled={busy}
                      onClick={async () => {
                        if (await askConfirm(t(`${K}.speech.confirmRemove`, { variant })))
                          void act(() => api.removeOrganisationMascotSpeech(token, variant, lang));
                      }}
                    >
                      {t(`${K}.slots.remove`)}
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
