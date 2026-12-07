"use client";
/**
 * The overview panel of a creative room: description, current projects, members and the room's settings window.
 * Its own part because it holds its own form state apart from the room around the canvas.
 */
import { useState } from "react";
import type { CreativeMember, CreativeProject, CreativeSpace, CreativeWorkMode } from "@academy/contracts";
import { CreativeClassSource } from "@/components/creative/class-source";
import { Badge, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { Panel } from "./panels";

/** The room's own page: what it is about, what runs now, who is in it; managers open its settings here. */
export function Overview({
  token,
  space,
  members,
  projects,
  manage,
  busy,
  run,
  onOpen,
  error,
}: {
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
  projects: CreativeProject[];
  manage: boolean;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  onOpen: (panel: Panel) => void;
  error?: string | null;
}) {
  const { t, dateTime } = useI18n();
  const client = api.creative(token);
  const [title, setTitle] = useState(space.title),
    [description, setDescription] = useState(space.description),
    [mode, setMode] = useState<CreativeWorkMode>(space.defaultWorkMode),
    [assistant, setAssistant] = useState(space.assistant);
  const writable = manage && space.status === "active";
  const active = projects.filter((p) => !p.archived);
  const trainers = members.filter((m) => m.status === "active" && ["owner", "trainer"].includes(m.role));
  const learners = members.filter((m) => m.status === "active" && m.role === "student");
  /** The room's settings are a window (nothing unfolds under the overview). */
  const [settings, setSettings] = useState(false);
  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("creative.room.tabs.overview")}</h2>
          {manage && (
            <Button
              variant="secondary"
              onClick={() => (
                setTitle(space.title),
                setDescription(space.description),
                setMode(space.defaultWorkMode),
                setAssistant(space.assistant),
                setSettings(true)
              )}
            >
              {t("creative.roomSettings")}
            </Button>
          )}
        </div>
        {space.description ? (
          <p className="whitespace-pre-wrap text-sm">{space.description}</p>
        ) : (
          <p className="text-sm text-slate-500">{t("creative.room.noDescription")}</p>
        )}
        <p className="text-sm text-slate-500">
          {t("creative.room.defaultMode", { mode: t(`creative.modes.${space.defaultWorkMode}`) })}
        </p>
      </Card>
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{t("creative.room.currentProjects")}</h3>
          <Button variant="ghost" onClick={() => onOpen("projects")}>
            {t("creative.room.allProjects")}
          </Button>
        </div>
        {!active.length && <p className="text-sm text-slate-500">{t("creative.projects.empty")}</p>}
        <ul className="space-y-2">
          {active.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{p.title}</span>
              <Badge>{t(`creative.modes.${p.workMode}`)}</Badge>
              {p.dueAt && (
                <span className="text-xs text-slate-500">
                  {t("creative.projects.due")}: {dateTime(p.dueAt)}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Card className="space-y-3">
        <h3 className="font-semibold">{t("creative.members")}</h3>
        <p className="text-sm text-slate-500">
          {space.className ? t("creative.room.membersFromClass") : t("creative.membersHint")}
        </p>
        <p className="text-sm">
          <span className="font-medium">{t("creative.room.trainers")}:</span>{" "}
          {trainers.map((m) => m.name + (m.me ? ` (${t("creative.you")})` : "")).join(", ") || "–"}
        </p>
        <p className="text-sm">
          <span className="font-medium">{t("creative.room.learners")}:</span>{" "}
          {learners.map((m) => m.name + (m.me ? ` (${t("creative.you")})` : "")).join(", ") || "–"}
        </p>
      </Card>
      {manage && (
        <FormDialog
          open={settings}
          onClose={() => setSettings(false)}
          size="lg"
          title={t("creative.roomSettings")}
          error={settings ? error : null}
          dirty={
            title !== space.title ||
            description !== space.description ||
            mode !== space.defaultWorkMode ||
            assistant !== space.assistant
          }
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => client.update(space.id, { title, description, defaultWorkMode: mode, assistant })).then(
                (ok) => ok && setSettings(false),
              );
            }}
          >
            <Field label={t("creative.name")}>
              <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label={t("creative.description")}>
              <Textarea maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field label={t("creative.room.defaultModeLabel")}>
              <Select value={mode} onChange={(e) => setMode(e.target.value as CreativeWorkMode)}>
                {(["open", "closed", "groups"] as const).map((m) => (
                  <option key={m} value={m}>
                    {t(`creative.modes.${m}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-xs text-slate-500">{t(`creative.modes.${mode}Hint`)}</p>
            {/* Learners may use the canvas assistant here (ADR 0122); off until the trainers allow it. */}
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={assistant}
                onChange={(e) => setAssistant(e.target.checked)}
              />
              <span>
                {t("creative.room.assistantLabel")}
                <span className="mt-1 block text-xs text-slate-500">{t("creative.room.assistantHint")}</span>
              </span>
            </label>
            <div className="flex flex-wrap gap-3">
              <Button disabled={busy || !title.trim()}>{t("creative.save")}</Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(() => client.update(space.id, { status: space.status === "active" ? "archived" : "active" }))
                }
              >
                {t(space.status === "active" ? "creative.archive" : "creative.reopen")}
              </Button>
            </div>
          </form>
          {writable && space.scope === "organisation" && space.kind === "class" && !space.classId && (
            <div className="mt-4">
              <CreativeClassSource token={token} space={space} onSynced={() => void run(async () => {})} />
            </div>
          )}
        </FormDialog>
      )}
    </div>
  );
}
