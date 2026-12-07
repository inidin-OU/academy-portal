"use client";

// Teams in the administration: the list, creating one, and a team's trainings, members and settings.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  TeamRole,
  type CourseSummary,
  type EntraGroup,
  type PersonView,
  type SsoConnectionView,
  type TeamDetail,
  type TeamSummary,
  type TrainingKind,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Field, Input, Select } from "@/components/ui";
import { PanelHeader, useFeedback } from "./admin";
import { TeamLeadsEditor } from "./management";
import { askConfirm } from "@/components/dialogs";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { ListToolbar, SummaryList, SummaryRow, matches } from "@/components/summary-list";
import { PillTabs } from "@/components/tabs";
import { TeamFilter, teamPasses, useTeamSourceName, type TeamFilterValue } from "@/components/teams/team-filter";

/** Admin → Teams: teams, their members, a role they grant, and the trainings they require. */
export function TeamsPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const { quiet, view } = useFeedback();
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<TeamFilterValue>("");
  const creating = useDialog();
  const [how, setHow] = useState<"manual" | "directory">("manual");
  const load = useCallback(() => void quiet(async () => setTeams((await api.teams.list(token)).teams)), [token, quiet]);
  useEffect(load, [load]);

  const create = async () => {
    const { team } = await api.teams.create(token, { name });
    setName("");
    load();
    setOpen(team.id);
  };
  const sourceName = useTeamSourceName();
  const shown = (teams ?? []).filter((team) => matches(search, team.name) && teamPasses(team, filter));
  const current = open ? teams?.find((x) => x.id === open) : undefined;

  return (
    <Card className="space-y-4">
      <PanelHeader
        title={t("admin.teams.title")}
        subtitle={t("admin.teams.subtitle")}
        action={<Button onClick={() => (setHow("manual"), creating.show())}>{t("admin.teams.newTeam")}</Button>}
      />
      {view}
      {teams && teams.length > 0 && (
        <ListToolbar
          search={search}
          onSearch={setSearch}
          filters={<TeamFilter teams={teams} value={filter} onChange={setFilter} />}
          count={teams.length}
          shown={shown.length}
        />
      )}
      {teams && (
        <SummaryList
          empty={teams.length ? t("admin.people.noMatch") : t("admin.teams.none")}
          label={t("admin.teams.title")}
        >
          {shown.map((team) => (
            <SummaryRow
              key={team.id}
              testId="team"
              title={team.name}
              meta={t("admin.teams.counts", { members: team.members, trainings: team.requirements })}
              aside={
                <>
                  {team.source !== "manual" && <Badge tone="brand">{sourceName(team.source)}</Badge>}
                  {team.syncError && <Badge tone="amber">{t("admin.teams.syncError")}</Badge>}
                </>
              }
              onOpen={() => setOpen(team.id)}
            />
          ))}
        </SummaryList>
      )}
      <FormDialog
        {...creating.props}
        title={t("admin.teams.newTeam")}
        size="lg"
        onSubmit={how === "manual" ? create : undefined}
        submitLabel={t("admin.teams.create")}
        submitDisabled={!name.trim()}
        dirty={!!name.trim()}
      >
        <PillTabs
          tabs={[
            { id: "manual" as const, label: t("admin.teams.manual") },
            { id: "directory" as const, label: t("admin.teams.fromEntra") },
          ]}
          value={how}
          onChange={setHow}
        />
        {how === "manual" ? (
          <Field label={t("admin.teams.name")}>
            <Input
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("admin.teams.namePlaceholder")}
            />
          </Field>
        ) : (
          <EntraTeamForm token={token} onCreated={(id) => (load(), creating.hide(), setOpen(id))} />
        )}
      </FormDialog>
      {current && (
        <FormDialog
          open
          onClose={() => setOpen(null)}
          size="lg"
          title={current.name}
          intro={t("admin.teams.counts", { members: current.members, trainings: current.requirements })}
        >
          <TeamEditor token={token} id={current.id} onChanged={load} onRemoved={() => (setOpen(null), load())} />
        </FormDialog>
      )}
    </Card>
  );
}

/** A team whose members come from a group of the organisation's directory (Microsoft Entra or Google Workspace). */
function EntraTeamForm({ token, onCreated }: { token: string; onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [connections, setConnections] = useState<SsoConnectionView[]>([]);
  const [connectionId, setConnectionId] = useState("");
  const [q, setQ] = useState("");
  const [groups, setGroups] = useState<EntraGroup[] | null>(null);
  useEffect(() => {
    void quiet(async () => {
      // Entra sign-ins read their directory with their app registration; Google ones need a service account.
      const readable = (await api.sso.get(token)).connections.filter(
        (c) => c.provider === "microsoft" || (c.provider === "google" && c.directory),
      );
      setConnections(readable);
      setConnectionId(readable[0]?.id ?? "");
    });
  }, [token, quiet]);
  if (!connections.length) return null;
  const search = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => setGroups((await api.teams.entraGroups(token, connectionId, q)).groups));
  };
  const pick = (g: EntraGroup) =>
    void run(async () => {
      const { team } = await api.teams.create(token, {
        name: g.displayName,
        directory: { connectionId, groupId: g.id },
      });
      setGroups(null);
      setQ("");
      onCreated(team.id);
      return team.syncError ? undefined : t("admin.teams.entraCreated", { name: team.name, members: team.members });
    });
  return (
    <div className="space-y-2" data-testid="entra-team">
      <p className="text-xs text-slate-500">{t("admin.teams.fromEntraHint")}</p>
      {view}
      <form onSubmit={search} className="flex flex-wrap gap-2">
        {connections.length > 1 && (
          <Select
            value={connectionId}
            onChange={(e) => setConnectionId(e.target.value)}
            aria-label={t("admin.signIn.title")}
            className="max-w-xs"
          >
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("admin.teams.searchGroups")}
          aria-label={t("admin.teams.searchGroups")}
          className="max-w-xs"
        />
        <Button type="submit" variant="secondary">
          {t("admin.teams.search")}
        </Button>
      </form>
      {groups?.length === 0 && <p className="text-sm text-slate-500">{t("admin.teams.noGroups")}</p>}
      <ul className="space-y-1 text-sm">
        {groups?.map((g) => (
          <li key={g.id} className="flex items-center gap-2">
            <span className="font-medium">{g.displayName}</span>
            {g.mail && <span className="text-xs text-slate-500">{g.mail}</span>}
            <Button variant="ghost" className="ml-auto px-2 py-1" onClick={() => pick(g)}>
              {t("admin.teams.useGroup")}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const emptyTraining = { courseId: "", kind: "mandatory" as TrainingKind, dueDays: "30", recurMonths: "" };

/** Where a synced member came from, as the member's badge says it. */
const syncLabel = (source: string, t: (key: "rules.teamBadge") => string) =>
  source === "google"
    ? "Google"
    : source === "scim"
      ? "SCIM"
      : source === "hr"
        ? "HR"
        : source === "rule"
          ? t("rules.teamBadge")
          : "Entra";

function TeamEditor({
  token,
  id,
  onChanged,
  onRemoved,
}: {
  token: string;
  id: string;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  const { t, dateTime } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [people, setPeople] = useState<PersonView[]>([]);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [adding, setAdding] = useState("");
  const [training, setTraining] = useState(emptyTraining);
  const [part, setPart] = useState<"trainings" | "members" | "settings">("trainings");
  useEffect(() => {
    void quiet(async () => {
      const [a, b, c] = await Promise.all([api.teams.get(token, id), api.users(token), api.listCourses(token)]);
      setTeam(a.team);
      setPeople(b.users.filter((p) => p.status !== "erased" && !p.external));
      setCourses(c.courses.filter((x) => x.status === "published"));
    });
  }, [token, id, quiet]);
  const apply = (fn: () => Promise<{ team: TeamDetail }>, notice?: string) =>
    run(async () => {
      setTeam((await fn()).team);
      onChanged();
      return notice;
    });
  if (!team) return view;
  const members = new Set(team.people.map((p) => p.userId));
  const required = new Set(team.trainings.map((q) => q.course.id));

  const addTraining = (e: FormEvent) => {
    e.preventDefault();
    void apply(
      () =>
        api.teams.require(token, id, {
          courseId: training.courseId,
          kind: training.kind,
          dueDays: Number(training.dueDays) || 30,
          recurMonths: training.recurMonths ? Number(training.recurMonths) : null,
        }),
      t("admin.teams.trainingAdded"),
    ).then(() => setTraining(emptyTraining));
  };

  return (
    <div className="space-y-5">
      <PillTabs
        tabs={[
          { id: "trainings" as const, label: t("admin.teams.trainings"), count: team.trainings.length },
          { id: "members" as const, label: t("admin.teams.members"), count: team.people.length },
          { id: "settings" as const, label: t("admin.teams.settings") },
        ]}
        value={part}
        onChange={setPart}
      />
      {view}
      {part === "settings" && (
        <>
          <TeamLeadsEditor token={token} teamId={id} people={people} />
          {(team.source === "entra" || team.source === "google") && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {team.syncError ? (
                <span className="text-amber-700 dark:text-amber-400">
                  {t("admin.teams.syncFailed", { error: team.syncError })}
                </span>
              ) : (
                <span className="text-slate-500">
                  {team.syncedAt
                    ? t("admin.teams.syncedAt", { date: dateTime(team.syncedAt) })
                    : t("admin.teams.notSynced")}
                </span>
              )}
              <Button
                variant="secondary"
                className="ml-auto px-2 py-1"
                onClick={() => void apply(() => api.teams.sync(token, id), t("admin.teams.synced"))}
              >
                {t("admin.teams.syncNow")}
              </Button>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("admin.teams.grantsRole")} hint={t("admin.teams.grantsRoleHint")}>
              <Select
                value={team.grantsRole ?? ""}
                onChange={(e) =>
                  void apply(() =>
                    api.teams.update(token, id, { grantsRole: (e.target.value || null) as TeamRole | null }),
                  )
                }
              >
                <option value="">{t("admin.teams.noRole")}</option>
                {TeamRole.options.map((r) => (
                  <option key={r} value={r}>
                    {t(`common.roles.${r}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <Button
              variant="ghost"
              className="px-2 py-1 text-red-700! dark:text-red-400!"
              onClick={async () =>
                (await askConfirm(t("admin.teams.removeConfirm", { name: team.name }))) &&
                void run(async () => (await api.teams.remove(token, id), onRemoved()))
              }
            >
              {t("admin.teams.removeTeam")}
            </Button>
          </div>
        </>
      )}

      {part === "trainings" && (
        <section className="space-y-2">
          {team.trainings.length === 0 && <p className="text-sm text-slate-500">{t("admin.teams.noTrainings")}</p>}
          <ul className="space-y-1 text-sm">
            {team.trainings.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-2" data-testid="team-training">
                <Badge tone={q.kind === "mandatory" ? "amber" : "slate"}>{t(`admin.teams.kind.${q.kind}`)}</Badge>
                <span className="font-medium">{q.course.title}</span>
                <span className="text-xs text-slate-500">
                  {t("admin.teams.dueIn", { days: q.dueDays })}
                  {q.recurMonths
                    ? ` · ${t("admin.teams.every", { months: q.recurMonths })}`
                    : ` · ${t("admin.teams.once")}`}
                </span>
                <Button
                  variant="ghost"
                  className="ml-auto px-2 py-1"
                  onClick={async () =>
                    (await askConfirm(t("admin.teams.removeTrainingConfirm", { course: q.course.title }))) &&
                    void apply(() => api.teams.unrequire(token, id, q.id))
                  }
                >
                  {t("admin.teams.remove")}
                </Button>
              </li>
            ))}
          </ul>
          <form onSubmit={addTraining} className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-end">
            <Field label={t("admin.teams.course")}>
              <Select
                required
                value={training.courseId}
                onChange={(e) => setTraining({ ...training, courseId: e.target.value })}
              >
                <option value="">{t("admin.teams.chooseCourse")}</option>
                {courses
                  .filter((c) => !required.has(c.id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label={t("admin.teams.kindLabel")}>
              <Select
                value={training.kind}
                onChange={(e) => setTraining({ ...training, kind: e.target.value as TrainingKind })}
              >
                <option value="mandatory">{t("admin.teams.kind.mandatory")}</option>
                <option value="optional">{t("admin.teams.kind.optional")}</option>
              </Select>
            </Field>
            <Field label={t("admin.teams.dueDays")}>
              <Input
                type="number"
                min={1}
                max={730}
                className="w-24"
                value={training.dueDays}
                onChange={(e) => setTraining({ ...training, dueDays: e.target.value })}
              />
            </Field>
            <Field label={t("admin.teams.recurMonths")}>
              <Input
                type="number"
                min={1}
                max={120}
                className="w-24"
                placeholder="—"
                value={training.recurMonths}
                onChange={(e) => setTraining({ ...training, recurMonths: e.target.value })}
              />
            </Field>
            <Button type="submit">{t("admin.teams.require")}</Button>
          </form>
        </section>
      )}

      {part === "members" && (
        <section className="space-y-2">
          {team.source !== "manual" && <p className="text-xs text-slate-500">{t("admin.teams.syncedHint")}</p>}
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {team.people.map((m) => (
              <li key={m.userId} className="flex items-center gap-2 py-1.5" data-testid="team-member">
                <span className="font-medium">{m.name}</span>
                <span className="min-w-0 truncate text-xs text-slate-500">{m.email}</span>
                {m.source === "sync" && <Badge tone="brand">{syncLabel(team.source, t)}</Badge>}
                <Button
                  variant="ghost"
                  className="ml-auto px-2 py-1"
                  onClick={() => void apply(() => api.teams.removeMember(token, id, m.userId))}
                >
                  {t("admin.teams.remove")}
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Select
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              aria-label={t("admin.teams.addMember")}
              className="max-w-sm"
            >
              <option value="">{t("admin.teams.choosePerson")}</option>
              {people
                .filter((p) => !members.has(p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.email})
                  </option>
                ))}
            </Select>
            <Button
              variant="secondary"
              disabled={!adding}
              onClick={() => void apply(() => api.teams.addMembers(token, id, [adding])).then(() => setAdding(""))}
            >
              {t("admin.teams.addMember")}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

/** Home: the person's required trainings (kept here for the imports that name this file). */
export { MyTrainingsCard } from "@/components/teams/my-trainings";
