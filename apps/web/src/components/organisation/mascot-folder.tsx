"use client";
import { useState, type ReactNode } from "react";
import type { OrganisationMascotView } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { base64, planFolder, type FolderPlan } from "@/lib/mascot-folder";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Manage → Organisation → Mascot, the folder upload (ADR 0370): a folder named by slots goes into a
 * draft one by one and live together at the end. What was found and how the upload goes shows in a
 * window after picking. Also the speech loop helpers and the page's section frame.
 */
const K = "admin.organisation.mascot";
type Outcome = { name: string; ok: boolean; message?: string };

/** A speech loop's request from its three files; a string when timing.json can't be read. */
export async function speechBody(files: {
  webm: File;
  sprite: File;
  timing: File;
}): Promise<{ timing: unknown; webm: string; sprite: string } | null> {
  let timing: unknown;
  try {
    timing = JSON.parse(await files.timing.text());
  } catch {
    return null;
  }
  return { timing, webm: await base64(files.webm), sprite: await base64(files.sprite) };
}

/** A speech loop's three files among those chosen from its folder. */
export function speechFiles(list: File[]): { webm: File; sprite: File; timing: File } | null {
  const own = list.filter((f) => (f.webkitRelativePath || f.name).split("/").length <= 2);
  const one = (test: (n: string) => boolean) => {
    const found = own.filter((f) => test(f.name.toLowerCase()));
    return found.length === 1 ? found[0] : undefined;
  };
  const webm = one((n) => n.endsWith(".webm"));
  const sprite = one((n) => n.endsWith(".sprite.webp")) ?? one((n) => n.endsWith(".webp"));
  const timing = one((n) => n === "timing.json");
  return webm && sprite && timing ? { webm, sprite, timing } : null;
}

export function FolderPicker({
  label,
  disabled,
  onPick,
}: {
  label: string;
  disabled: boolean;
  onPick: (files: File[]) => void;
}) {
  return (
    <label
      className={`inline-flex cursor-pointer items-center rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 ${disabled ? "pointer-events-none opacity-50" : ""}`}
    >
      {label}
      <input
        type="file"
        className="sr-only"
        multiple
        disabled={disabled}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        onChange={(e) => {
          const l = e.target.files;
          if (l?.length) onPick(Array.from(l));
          e.target.value = "";
        }}
      />
    </label>
  );
}

export function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {intro && <p className="mt-0.5 text-sm text-slate-500">{intro}</p>}
      </div>
      {children}
    </Card>
  );
}

const SKIPPED: Record<FolderPlan<File>["skipped"][number]["reason"], string> = {
  unknown: "skippedUnknown",
  twice: "skippedTwice",
  speech: "skippedSpeech",
  folder: "skippedFolder",
};

function Failures({ list }: { list: Outcome[] }) {
  if (!list.length) return null;
  return (
    <ul className="list-disc pl-5 text-sm text-red-700 dark:text-red-300">
      {list.map((o) => (
        <li key={o.name}>
          <code>{o.name}</code>: {o.message}
        </li>
      ))}
    </ul>
  );
}

/** A folder named by slots: into a draft one by one, live together at the end. */
export function Folder({
  view,
  token,
  lang,
  rights,
  onDone,
  reload,
}: {
  view: OrganisationMascotView;
  token: string;
  lang: string;
  rights: boolean;
  onDone: (v: OrganisationMascotView) => void;
  reload: () => Promise<void>;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [plan, setPlan] = useState<FolderPlan<File> | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(list: File[]) {
    setProblem(null);
    setResult(null);
    setOutcomes([]);
    if (!rights) return setProblem(t(`${K}.rights.needed`));
    const p = planFolder(
      list,
      view.registry.slots.map((s) => s.key),
      view.registry.speech,
    );
    setPlan(p);
    if (!p.pictures.length && !p.speech.length) return setResult(t(`${K}.folder.nothing`));
    setSending(true);
    try {
      await api.startOrganisationMascotDraft(token);
      const done: Outcome[] = [];
      const note = (o: Outcome) => {
        done.push(o);
        setOutcomes((x) => [...x, o]);
      };
      for (const { slot, file } of p.pictures) {
        try {
          await api.uploadOrganisationMascotSlot(token, slot, file, true);
          note({ name: file.name, ok: true });
        } catch (err) {
          note({ name: file.name, ok: false, message: errorText(err) });
        }
      }
      for (const s of p.speech) {
        const name = `speech.${s.variant}/`;
        const body = await speechBody(s);
        if (!body) {
          note({ name, ok: false, message: t(`${K}.folder.badTiming`) });
          continue;
        }
        try {
          await api.uploadOrganisationMascotSpeech(token, s.variant, body, true);
          note({ name, ok: true });
        } catch (err) {
          note({ name, ok: false, message: errorText(err) });
        }
      }
      const taken = done.filter((o) => o.ok).length;
      if (!taken) {
        await api.dropOrganisationMascotDraft(token).catch(() => null);
        return setResult(t(`${K}.folder.nothing`));
      }
      const skipped = [...p.skipped.map((s) => s.path), ...done.filter((o) => !o.ok).map((o) => o.name)];
      onDone(await api.finishOrganisationMascotDraft(token, skipped, lang));
      setResult(t(`${K}.folder.done`, { done: taken }));
    } catch (err) {
      setProblem(errorText(err));
      await reload().catch(() => null);
    } finally {
      setSending(false);
    }
  }

  const total = plan ? plan.pictures.length + plan.speech.length : 0;
  return (
    <Section title={t(`${K}.folder.title`)} intro={t(`${K}.folder.hint`)}>
      <FolderPicker label={t(`${K}.folder.choose`)} disabled={sending} onPick={(l) => void send(l)} />
      {!plan && <ErrorText error={problem} />}
      {plan && (
        <FormDialog
          open
          onClose={() => setPlan(null)}
          title={t(`${K}.folder.title`)}
          busy={sending}
          error={problem}
          testId="mascot-folder-plan"
          footer={
            <>
              <span className="flex-1" />
              <Button type="button" variant="secondary" disabled={sending} onClick={() => setPlan(null)}>
                {t("common.close")}
              </Button>
            </>
          }
        >
          <div className="space-y-1 text-sm" aria-live="polite">
            <p>
              {t(`${K}.folder.plan`, {
                pictures: plan.pictures.length,
                speech: plan.speech.length,
                skipped: plan.skipped.length,
              })}
            </p>
            {total > 0 && <progress className="w-full" max={total} value={outcomes.length} />}
            {result && <p className="text-teal-700 dark:text-teal-300">{result}</p>}
            {outcomes.some((o) => !o.ok) && <p className="font-medium">{t(`${K}.folder.failed`)}</p>}
            <Failures list={outcomes.filter((o) => !o.ok)} />
            {plan.skipped.length > 0 && (
              <details>
                <summary className="cursor-pointer font-medium">
                  {t(`${K}.folder.skipped`)} ({plan.skipped.length})
                </summary>
                <ul className="list-disc pl-5 text-slate-600 dark:text-slate-400">
                  {plan.skipped.map((s) => (
                    <li key={s.path}>
                      <code>{s.path}</code>: {t(`${K}.folder.${SKIPPED[s.reason]}` as MessageKey)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </FormDialog>
      )}
    </Section>
  );
}
