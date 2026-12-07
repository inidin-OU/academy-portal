"use client";
/** The open project's card and the form for new work in it; the page keeps the state and does the saving. */
import type { CreativeArtifactKind, CreativeProject } from "@academy/contracts";
import { Badge, Button, Card, Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** The project's briefing, due date and way of working, with the buttons of people who manage it. */
export function ProjectSummary({
  project,
  manage,
  busy,
  onEdit,
  onToggleArchive,
  onToggleGallery,
}: {
  project: CreativeProject;
  manage: boolean;
  busy: boolean;
  onEdit: () => void;
  onToggleArchive: () => void;
  onToggleGallery: () => void;
}) {
  const { t, dateTime } = useI18n();
  return (
    <Card className="space-y-3">
      <h3 className="text-lg font-semibold">{project.title}</h3>
      <p className="whitespace-pre-wrap break-words text-sm">{project.briefing}</p>
      <p className="text-sm text-slate-500">
        {t("creative.projects.due")}: {project.dueAt ? dateTime(project.dueAt) : t("creative.projects.noDue")}
      </p>
      {project.archived && <Badge>{t("creative.archived")}</Badge>}
      {manage && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={onEdit}>
            {t("creative.projects.edit")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onToggleArchive}>
            {t(project.archived ? "creative.reopen" : "creative.archive")}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{t(`creative.modes.${project.workMode}`)}</Badge>
        {project.galleryOpen && <Badge tone="amber">{t("creative.modes.galleryOpen")}</Badge>}
      </div>
      <p className="text-sm text-slate-500">{t(`creative.modes.${project.workMode}Hint`)}</p>
      {manage && !project.archived && project.workMode !== "open" && (
        <Button variant="secondary" disabled={busy} onClick={onToggleGallery}>
          {t(project.galleryOpen ? "creative.modes.closeGallery" : "creative.modes.openGallery")}
        </Button>
      )}
    </Card>
  );
}

/** Starts a new piece of work in the project: a title and a kind. */
export function NewWorkCard({
  project,
  manage,
  busy,
  title,
  kind,
  onTitle,
  onKind,
  onCreate,
}: {
  project: CreativeProject;
  manage: boolean;
  busy: boolean;
  title: string;
  kind: CreativeArtifactKind;
  onTitle: (title: string) => void;
  onKind: (kind: CreativeArtifactKind) => void;
  onCreate: () => void;
}) {
  const { t } = useI18n();
  return (
    <Card>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          onCreate();
        }}
      >
        <Field label={t("creative.projects.newWork")}>
          <Input required maxLength={200} value={title} onChange={(e) => onTitle(e.target.value)} disabled={busy} />
        </Field>
        <Field label={t("creative.artifacts.kind")}>
          <Select value={kind} onChange={(e) => onKind(e.target.value as CreativeArtifactKind)} disabled={busy}>
            {(["whiteboard", "canvas", "document", "mermaid", "file", "protocol", "link"] as const).map((k) => (
              <option key={k} value={k}>
                {t(`creative.artifacts.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Button disabled={busy || !title.trim()}>{t("creative.artifacts.create")}</Button>
      </form>
      <p className="mt-2 text-xs text-slate-500">
        {t(manage ? "creative.modes.trainerWork" : `creative.modes.${project.workMode}Work`)}
      </p>
    </Card>
  );
}
