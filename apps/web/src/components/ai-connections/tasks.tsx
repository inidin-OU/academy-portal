"use client";

/** Tasks: one row per task with its providers in order. */
import { useVoiceNames } from "@/components/my-voice";
import { Badge, Button, Select } from "@/components/ui";
import { taskRowShape } from "@/lib/ai-task-row";
import { useI18n } from "@/lib/i18n";
import {
  AI_EFFORTS,
  AI_PURPOSE_DEFAULT,
  AI_PURPOSE_ROLE,
  type AiConnectionView,
  type AiEffort,
  type AiPurpose,
  type AiTaskUse,
} from "@academy/contracts";
import { type InheritFrom, isText, modelFor, type OtherRole, useVendorName } from "./common";

// ── Tasks ────────────────────────────────────────────────────────────────

/**
 * One task's providers in order: the first serves, the backups step in when it fails. A task with a
 * default (AI_PURPOSE_DEFAULT) may have none of its own ("wie Standard", "wie Video-Transkripte").
 * Embeddings and narration never fall back (vectors only compare within one model, a course's voice
 * stays the same), so they take one provider.
 */
/** What a task without providers of its own says, where that needs saying (ownOnly: the protection mode, ADR 0513). */
function emptyKey(purpose: AiPurpose, ownOnly: boolean) {
  if (ownOnly) return "aiSetup.tasks.ownOnly" as const;
  if (purpose === "embeddings") return "aiSetup.tasks.embeddingsEmpty" as const;
  if (purpose === "chat.default") return "aiSetup.tasks.defaultEmpty" as const;
  if (purpose === "transcription.media") return "aiSetup.tasks.transcriptionEmpty" as const;
  if (purpose === "speech.narration") return "aiSetup.tasks.speechEmpty" as const;
  return purpose === "voice.agent" ? ("aiSetup.tasks.liveEmpty" as const) : null;
}

/** What a task row's notes and effort read. */
interface TaskState {
  purpose: AiPurpose;
  ids: string[];
  onChange: (ids: string[]) => void;
  from: InheritFrom | undefined;
  inheritUses: string | null;
  empty: string | null;
  liveFirst: AiConnectionView | undefined;
  liveModel: string | undefined;
  max: number;
  free: AiConnectionView[];
  slots: Omit<ReturnType<typeof taskRowShape>, "moods" | "max">;
  name: string;
  role: (typeof AI_PURPOSE_ROLE)[AiPurpose];
  effort: AiEffort | null;
  use: AiTaskUse | null;
  onEffort: (e: AiEffort | null) => void;
}

/** Under a task's providers: what its default means now, why it has none, what serves it live, adding a backup. */
function TaskNotes({ s }: { s: TaskState }) {
  const { t } = useI18n();
  const { ids, onChange, from, inheritUses, empty, liveFirst, liveModel, max, free, slots, name } = s;
  return (
    <>
      {!ids.length && from && inheritUses && (
        <p className="mt-1 text-xs text-slate-500">{t("aiSetup.tasks.inheritUses", { provider: inheritUses })}</p>
      )}
      {!ids.length && empty && <p className="mt-1 text-xs text-slate-500">{empty}</p>}
      {liveFirst && liveModel && (
        <p className="mt-1 text-xs text-slate-500" data-testid="ai-task-live-serves">
          {t("aiSetup.tasks.liveServes", { model: liveModel, provider: liveFirst.name })}
        </p>
      )}
      {ids.length > 0 && ids.length < max && free.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          className="mt-1 px-2 py-1 text-sm"
          onClick={() => onChange([...ids, free[0]!.id])}
          aria-label={t(slots.addLabel, { task: name })}
        >
          {t(slots.add)}
        </Button>
      )}
    </>
  );
}

/** A text task's own effort (ADR 0416), and whether and how its provider takes it. */
function TaskEffort({ s }: { s: TaskState }) {
  const { t } = useI18n();
  const vendorName = useVendorName();
  const { purpose, role, name, effort, use, onEffort } = s;
  return (
    <>
      {isText(role) ? (
        <>
          <Select
            value={effort ?? ""}
            aria-label={t("aiSetup.effort.modelLabel", { role: name })}
            onChange={(e) => onEffort((e.target.value || null) as AiEffort | null)}
            data-testid={`ai-task-effort-${purpose}`}
          >
            <option value="">
              {t("aiSetup.effort.modelSetting", { level: t(`aiSetup.efforts.${use?.model.effort ?? "medium"}`) })}
            </option>
            {AI_EFFORTS.map((e) => (
              <option key={e} value={e}>
                {t(`aiSetup.efforts.${e}`)}
              </option>
            ))}
          </Select>
          {use && !use.effort && (
            <p className="mt-1 text-xs text-slate-500">
              {t("aiSetup.effort.notUsed", { vendor: vendorName(use.connection.vendor) })}
            </p>
          )}
          {use?.effort && use.effort.sent !== use.effort.level && (
            <p className="mt-1 text-xs text-slate-500">
              {t("aiSetup.effort.sentAs", { level: t(`aiSetup.efforts.${use.effort.sent}`) })}
            </p>
          )}
        </>
      ) : (
        <span className="text-slate-400">–</span>
      )}
    </>
  );
}

export function TaskRow({
  purpose,
  ids,
  connections,
  inheritUses,
  ownOnly,
  onChange,
  effort,
  use,
  onEffort,
}: {
  purpose: AiPurpose;
  ids: string[];
  connections: AiConnectionView[];
  /** What "wie Standard" (or the task's other default) means right now. */
  inheritUses: string | null;
  /** Only providers of its own serve it: nothing is taken over (the protection mode, ADR 0513). */
  ownOnly: boolean;
  onChange: (ids: string[]) => void;
  /** The task's own effort (ADR 0416), what serves it now, and setting it. */
  effort: AiEffort | null;
  use: AiTaskUse | null;
  onEffort: (e: AiEffort | null) => void;
}) {
  const { t } = useI18n();
  const names = useVoiceNames();
  const role = AI_PURPOSE_ROLE[purpose];
  const name = t(`aiSetup.purposes.${purpose}`);
  const from = ownOnly ? undefined : (AI_PURPOSE_DEFAULT[purpose] as InheritFrom | undefined);
  const { moods, max, ...slots } = taskRowShape(purpose);
  const usable = connections.filter((c) => modelFor(c, purpose));
  const free = usable.filter((c) => !ids.includes(c.id));

  const optionText = (c: AiConnectionView) => {
    const m = modelFor(c, purpose);
    if (!m)
      return t("aiSetup.tasks.option", {
        name: c.name,
        model: isText(role) ? t("aiSetup.tasks.noTextModel") : t(`aiSetup.tasks.noRoleModel.${role as OtherRole}`),
      });
    const text = t("aiSetup.tasks.option", { name: c.name, model: m.model.model });
    return m.standIn ? `${text} ${t("aiSetup.tasks.standIn", { role: t(`aiSetup.roles.${m.model.role}`) })}` : text;
  };
  const options = (current: string | undefined) =>
    connections.map((c) => (
      <option key={c.id} value={c.id} disabled={!modelFor(c, purpose) || (ids.includes(c.id) && c.id !== current)}>
        {optionText(c)}
      </option>
    ));
  const set = (i: number, id: string) => onChange(ids.map((x, j) => (j === i ? id : x)));
  const move = (i: number, by: number) => {
    const next = [...ids];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };
  const emptyAt = emptyKey(purpose, ownOnly);
  const empty = emptyAt ? t(emptyAt) : null;
  /** Conversations (ADR 0235): which model serves them live. */
  const liveFirst = purpose === "voice.agent" && ids[0] ? connections.find((c) => c.id === ids[0]) : undefined;
  const liveModel = liveFirst ? modelFor(liveFirst, purpose)?.model.model : undefined;
  const s: TaskState = {
    purpose,
    ids,
    onChange,
    from,
    inheritUses,
    empty,
    liveFirst,
    liveModel,
    max,
    free,
    slots,
    name,
    role,
    effort,
    use,
    onEffort,
  };

  return (
    <tr className="align-top" data-testid={`ai-task-${purpose}`}>
      <th scope="row" className="py-3 pr-4 text-left font-normal">
        <span className="block text-sm font-medium">{name}</span>
        <span className="block max-w-xs text-xs text-slate-500">{t(`aiSetup.purposeHints.${purpose}`)}</span>
      </th>
      <td className="py-3 pr-4">
        <Badge tone={!isText(role) ? "slate" : role === "reasoning" ? "amber" : "brand"}>
          {t("aiSetup.tasks.needs", { role: t(`aiSetup.roles.${role}`) })}
        </Badge>
        {moods && (
          <span className="mt-1 block max-w-48 text-xs text-slate-500" data-testid={`ai-task-mood-${purpose}`}>
            <span className="block">{t("aiSetup.tasks.mood", { mood: names.mood(moods[0]!) })}</span>
            <span className="block">
              {t("aiSetup.tasks.moodHint", { others: moods.slice(1).map(names.mood).join(", ") })}
            </span>
          </span>
        )}
      </td>
      <td className="min-w-64 py-3">
        <ol className="space-y-2">
          <li className="flex flex-wrap items-center gap-2">
            <Select
              className="max-w-sm min-w-0 flex-1"
              value={ids[0] ?? ""}
              aria-label={t("aiSetup.tasks.firstLabel", { task: name })}
              onChange={(e) =>
                e.target.value ? (ids.length ? set(0, e.target.value) : onChange([e.target.value])) : onChange([])
              }
            >
              <option value="">{from ? t(`aiSetup.tasks.inherit.${from}`) : t("aiSetup.tasks.noneChosen")}</option>
              {options(ids[0])}
            </Select>
            {ids.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                className="px-2 py-1"
                onClick={() => move(0, 1)}
                aria-label={t("aiSetup.tasks.down", { name: connections.find((c) => c.id === ids[0])?.name ?? "" })}
              >
                ↓
              </Button>
            )}
          </li>
          {ids.slice(1).map((id, k) => {
            const i = k + 1;
            const c = connections.find((x) => x.id === id);
            const label = c?.name ?? id;
            return (
              <li key={id} className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">{t(slots.slot, { n: i })}</span>
                <Select
                  className="max-w-sm min-w-0 flex-1"
                  value={id}
                  aria-label={t(slots.label, { n: i, task: name })}
                  onChange={(e) => set(i, e.target.value)}
                >
                  {options(id)}
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  className="px-2 py-1"
                  onClick={() => move(i, -1)}
                  aria-label={t("aiSetup.tasks.up", { name: label })}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="px-2 py-1"
                  disabled={i === ids.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={t("aiSetup.tasks.down", { name: label })}
                >
                  ↓
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="px-2 py-1"
                  onClick={() => onChange(ids.filter((x) => x !== id))}
                  aria-label={t("aiSetup.tasks.removeBackup", { name: label, task: name })}
                >
                  ×
                </Button>
              </li>
            );
          })}
        </ol>
        <TaskNotes s={s} />
      </td>
      <td className="py-3 pl-2">
        <TaskEffort s={s} />
      </td>
    </tr>
  );
}
