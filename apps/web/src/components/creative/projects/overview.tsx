"use client";
/** The top of the projects area: its title with reload and create, and the choice of project. */
import type { CreativeProject } from "@academy/contracts";
import { Button, Card, Field, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** Title and hint of the projects area; people who manage the room may create a project. */
export function ProjectsHeader({
  busy,
  manage,
  onReload,
  onCreate,
}: {
  busy: boolean;
  manage: boolean;
  onReload: () => void;
  onCreate: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold">{t("creative.projects.title")}</h2>
        <p className="text-sm text-slate-500">{t("creative.projects.hint")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" disabled={busy} onClick={onReload}>
          {t("creative.projects.reload")}
        </Button>
        {manage && (
          <Button disabled={busy} onClick={onCreate}>
            {t("creative.projects.create")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The choice of project; an empty choice means none is open. */
export function ProjectPicker({
  projects,
  selected,
  busy,
  onSelect,
}: {
  projects: CreativeProject[];
  selected: string | null;
  busy: boolean;
  onSelect: (id: string | null) => void;
}) {
  const { t } = useI18n();
  return (
    <Card>
      <Field label={t("creative.projects.select")}>
        <Select disabled={busy} value={selected ?? ""} onChange={(e) => onSelect(e.target.value || null)}>
          <option value="">{t("creative.projects.select")}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
              {p.archived ? " · " + t("creative.archived") : ""}
            </option>
          ))}
        </Select>
      </Field>
      {!projects.length && <p className="mt-2 text-sm text-slate-500">{t("creative.projects.empty")}</p>}
    </Card>
  );
}
