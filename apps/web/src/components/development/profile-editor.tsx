"use client";

/** Editing a job profile: its skills, levels and ESCO links. */
import { EscoLinker } from "../esco-linker";
import { useState } from "react";
import type { JobProfile, JobProfileOptions } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { levelKeys } from "./common";

export function ProfileEditor({
  token,
  options,
  changed,
}: {
  token: string;
  options: JobProfileOptions;
  changed: () => void;
}) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [editing, setEditing] = useState<JobProfile | null>(null),
    [name, setName] = useState(""),
    [description, setDescription] = useState(""),
    [active, setActive] = useState(true);
  const [targets, setTargets] = useState<JobProfile["targets"]>([]),
    [skillId, setSkillId] = useState("");
  const [skillKey, setSkillKey] = useState(""),
    [skillName, setSkillName] = useState("");
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [profileOpen, setProfileOpen] = useState(false),
    [skillOpen, setSkillOpen] = useState(false);
  function edit(p: JobProfile | null) {
    setProfileOpen(true);
    setEditing(p);
    setName(p?.name ?? "");
    setDescription(p?.description ?? "");
    setActive(p?.active ?? true);
    setTargets(p?.targets ?? []);
    setError(null);
    setMessage("");
  }
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      await fn();
      changed();
      setMessage(t("development.saved"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <ErrorText error={error} />
      {message && <p role="status">{message}</p>}
      <Card className="space-y-3">
        <h2 className="font-semibold">{t("development.profiles")}</h2>
        {!options.profiles.length && <p>{t("development.noProfiles")}</p>}
        <SummaryList label={t("development.profiles")}>
          {options.profiles.map((p) => (
            <SummaryRow
              key={p.id}
              title={p.name}
              meta={t("development.targetCount", { count: p.targets.length })}
              aside={!p.active ? <Badge>{t("development.archived")}</Badge> : undefined}
              onOpen={() => edit(p)}
            />
          ))}
        </SummaryList>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => edit(null)}>
            {t("development.newProfile")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => (setError(null), setSkillOpen(true))}>
            {t("development.newSkill")}
          </Button>
        </div>
      </Card>
      <FormDialog
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        size="lg"
        title={t(editing ? "development.editProfile" : "development.newProfile")}
      >
        <ErrorText error={error} />
        {message && (
          <p role="status" className="text-sm text-emerald-700">
            {message}
          </p>
        )}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const body = { name, description, active, targets };
              const r = editing
                ? await api.jobProfiles.update(token, editing.id, { ...body, revision: editing.revision })
                : await api.jobProfiles.create(token, body);
              setEditing(r.profile);
            });
          }}
        >
          <Field label={t("development.name")}>
            <Input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("development.description")}>
            <Textarea maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            {t("development.active")}
          </label>
          <p className="text-sm text-slate-500">{t("development.profileHint")}</p>
          <div className="space-y-3">
            {targets.map((target) => (
              <div className="flex flex-wrap items-end gap-3" key={target.skillId}>
                <Field label={options.skills.find((s) => s.id === target.skillId)?.name ?? target.skillId}>
                  <Select
                    value={target.level}
                    onChange={(e) =>
                      setTargets((rows) =>
                        rows.map((r) => (r.skillId === target.skillId ? { ...r, level: Number(e.target.value) } : r)),
                      )
                    }
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {t(levelKeys[n] ?? levelKeys[0])}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setTargets((rows) => rows.filter((r) => r.skillId !== target.skillId))}
                >
                  {t("development.remove")}
                </Button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t("development.skill")}>
              <Select value={skillId} onChange={(e) => setSkillId(e.target.value)}>
                <option value="">{t("development.chooseSkill")}</option>
                {options.skills
                  .filter((s) => !targets.some((t) => t.skillId === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Button
              type="button"
              variant="secondary"
              disabled={!skillId || targets.length >= 100}
              onClick={() => {
                setTargets((rows) => [...rows, { skillId, level: 3 }]);
                setSkillId("");
              }}
            >
              {t("development.add")}
            </Button>
          </div>
          <Button disabled={busy || !targets.length || !name.trim()}>{t("development.save")}</Button>
        </form>
      </FormDialog>
      <FormDialog
        open={skillOpen}
        onClose={() => setSkillOpen(false)}
        title={t("development.newSkill")}
        intro={t("development.skillHint")}
      >
        <ErrorText error={error} />
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await api.jobProfiles.skill(token, { key: skillKey, name: skillName });
              setSkillKey("");
              setSkillName("");
              setSkillOpen(false);
            });
          }}
        >
          <Field label={t("development.name")}>
            <Input required maxLength={160} value={skillName} onChange={(e) => setSkillName(e.target.value)} />
          </Field>
          <Field label={t("development.skillKey")}>
            <Input
              required
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              maxLength={80}
              value={skillKey}
              onChange={(e) => setSkillKey(e.target.value)}
            />
          </Field>
          <Button disabled={busy || !skillName.trim() || !skillKey}>{t("development.add")}</Button>
        </form>
      </FormDialog>
      <EscoLinker token={token} skills={options.skills} />
    </div>
  );
}
