"use client";

/**
 * The upload areas of the organisation's knowledge, kept by administrators: the list, and the window
 * that adds or changes one with its audience and kit topics.
 */

import { FormDialog } from "@/components/form-dialog";
import { useEffect, useState, type FormEvent } from "react";
import type { ClassSummary, KnowledgeUploadAreaView } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { KitTopicPicker } from "../kit-topics";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { MoreText } from "@/components/more-text";

function AreaForm({
  token,
  classes,
  area,
  onSaved,
  onCancel,
}: {
  token: string;
  classes: ClassSummary[];
  area: KnowledgeUploadAreaView | null;
  onSaved: (a: KnowledgeUploadAreaView) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [name, setName] = useState(area?.name ?? "");
  const [all, setAll] = useState(area?.audience.all ?? true);
  const [classIds, setClassIds] = useState<string[]>(area?.audience.classIds ?? []);
  const [kitTopicIds, setKitTopicIds] = useState<string[]>(area?.kitTopicIds ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { name: name.trim(), audience: { all, classIds: all ? [] : classIds }, kitTopicIds };
      const { area: saved } = area
        ? await api.knowledge.updateUploadArea(token, area.id, body)
        : await api.knowledge.createUploadArea(token, body);
      onSaved(saved);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="upload-area-form">
      <form onSubmit={save} className="space-y-4">
        <h3 className="font-semibold">{area ? area.name : t("knowledge.uploads.areas.add")}</h3>
        <Field label={t("knowledge.uploads.areas.name")} hint={t("knowledge.uploads.areas.nameHint")}>
          <Input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {t("knowledge.sources.audience")}
          </legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="upload-audience" checked={all} onChange={() => setAll(true)} />
            {t("knowledge.sources.audienceAll")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="upload-audience" checked={!all} onChange={() => setAll(false)} />
            {t("knowledge.sources.audienceClasses")}
          </label>
          {!all && (
            <div className="ml-6 grid gap-1 sm:grid-cols-2">
              {classes.length === 0 && <p className="text-xs text-slate-500">{t("knowledge.sources.noClasses")}</p>}
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={classIds.includes(c.id)}
                    onChange={(e) =>
                      setClassIds(e.target.checked ? [...classIds, c.id] : classIds.filter((x) => x !== c.id))
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <KitTopicPicker token={token} value={kitTopicIds} onChange={setKitTopicIds} />
        <ErrorText error={error} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? t("knowledge.common.saving") : t("knowledge.common.save")}
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t("knowledge.common.cancel")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** The upload areas with their audience and document count; administrators add, change and delete them here. */
export function UploadAreasPanel({
  token,
  areas,
  onChange,
}: {
  token: string;
  areas: KnowledgeUploadAreaView[];
  onChange: (areas: KnowledgeUploadAreaView[]) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.classes(token).then(
      (r) => setClasses(r.classes),
      () => setClasses([]),
    );
  }, [token]);

  async function remove(a: KnowledgeUploadAreaView) {
    if (!(await askConfirm(t("knowledge.uploads.areas.deleteConfirm", { name: a.name })))) return;
    try {
      await api.knowledge.deleteUploadArea(token, a.id);
      onChange(areas.filter((x) => x.id !== a.id));
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-3" data-testid="upload-areas">
      <h3 className="font-semibold">{t("knowledge.uploads.areas.title")}</h3>
      <MoreText text={t("knowledge.uploads.areas.intro")} className="max-w-3xl text-sm text-slate-500" />
      <ErrorText error={error} />
      {areas.map((a) => (
        <Card key={a.id} className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">{a.name}</p>
            <p className="text-xs text-slate-500">
              {a.audience.all
                ? t("knowledge.sources.audienceAll")
                : t("knowledge.uploads.areas.classes", { count: a.audience.classIds.length })}{" "}
              ·{" "}
              {t("knowledge.uploads.areas.documents", {
                count: Object.values(a.counts).reduce((n, c) => n + (c ?? 0), 0),
              })}
            </p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(a.id)}>
              {t("knowledge.common.edit")}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void remove(a)}>
              {t("knowledge.common.delete")}
            </Button>
          </div>
        </Card>
      ))}
      <Button type="button" onClick={() => setEditing("new")}>
        {t("knowledge.uploads.areas.add")}
      </Button>
      {/* An upload area is added or changed in a window. */}
      <FormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing === "new" ? t("knowledge.uploads.areas.add") : (areas.find((a) => a.id === editing)?.name ?? "")}
      >
        {editing === "new" && (
          <AreaForm
            token={token}
            classes={classes}
            area={null}
            onCancel={() => setEditing(null)}
            onSaved={(s) => (onChange([...areas, s]), setEditing(null))}
          />
        )}
        {editing && editing !== "new" && areas.some((a) => a.id === editing) && (
          <AreaForm
            token={token}
            classes={classes}
            area={areas.find((a) => a.id === editing)!}
            onCancel={() => setEditing(null)}
            onSaved={(s) => (onChange(areas.map((x) => (x.id === s.id ? s : x))), setEditing(null))}
          />
        )}
      </FormDialog>
    </div>
  );
}
