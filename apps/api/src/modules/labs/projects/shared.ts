/**
 * The lab projects' rows, loading with access, views, programs and versions: shared by the route
 * parts and other lab modules, so none of them imports back from projects.ts.
 */
import { z } from "zod";
import * as Y from "yjs";
import {
  LAB_COLLAB_FILES,
  labEntryFile,
  labRunLanguage,
  type LabFiles,
  type LabLanguage,
  type LabProject,
  type LabProjectLanguage,
  type LabProjectMember,
  type LabProjectRole,
  type LabProjectSummary,
  type LabProjectVersion,
  type EnvResolution,
  type LabProjectEnvironment,
} from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { can } from "../../../auth/plugin.js";
import { teachesTaskClass } from "../class-teachers.js";
import type { LabActor } from "./actor.js";

/** The project id of a route's path. */
export const IdParams = z.object({ id: z.uuid() });

/** Projects per person and versions per project; the oldest versions make room for new ones. */
export const MAX_PROJECTS = 100;
const MAX_VERSIONS = 50;
/** People a project is shared with at most. */
export const MAX_MEMBERS = 30;

/** A project as the database holds it, with its task, document, environment and git repository. */
export interface ProjectRow {
  id: string;
  tenantId: string | null;
  ownerId: string | null;
  accountId: string | null;
  ownerName: string;
  title: string;
  language: LabProjectLanguage;
  files: LabFiles;
  revision: number;
  taskId: string | null;
  taskTitle: string | null;
  probeOf: string | null;
  collabDocId: string | null;
  /** A project in a lab environment (ADR 0184): its pinned version and what it resolved to. */
  environmentVersionId: string | null;
  environmentId: string | null;
  environmentTitle: string | null;
  environmentVersion: number | null;
  environmentResolution: EnvResolution | null;
  environmentImageStatus: string | null;
  environmentGit: boolean;
  gitRepoId: string | null;
  gitRepoName: string | null;
  updatedAt: Date;
}

/** A loaded project and what the actor may do with it. */
export interface LoadedProject {
  row: ProjectRow;
  role: LabProjectRole | "trainer";
  editable: boolean;
}

/** Selects projects with everything a `ProjectRow` holds; the caller adds the where clause. */
export const projectSelect = (tx: Tx) => tx`
  select p.id, p.tenant_id, p.owner_id, p.account_id, coalesce(u.name, '') as owner_name, p.title, p.language, p.files,
    p.revision, p.task_id, t.title as task_title, p.probe_of, d.id as collab_doc_id, p.updated_at,
    p.environment_version_id, ev.environment_id, e.title as environment_title, ev.version as environment_version,
    ev.resolution as environment_resolution, ei.status as environment_image_status,
    coalesce((ev.spec->'blocks') ? 'git', false) as environment_git, p.git_repo_id, gr.name as git_repo_name
  from lab_projects p
  left join users u on u.id = p.owner_id
  left join lab_class_tasks t on t.id = p.task_id
  left join collab_docs d on d.lab_project_id = p.id
  left join lab_environment_versions ev on ev.id = p.environment_version_id
  left join lab_environments e on e.id = ev.environment_id
  left join lab_environment_images ei on ei.hash = ev.hash
  left join git_repos gr on gr.id = p.git_repo_id and gr.trashed_at is null
`;

/** What a project list shows of a project. */
export const summary = (p: ProjectRow): LabProjectSummary => ({
  id: p.id,
  title: p.title,
  language: p.language,
  taskId: p.taskId,
  taskTitle: p.taskTitle,
  probeOf: p.probeOf,
  updatedAt: p.updatedAt.toISOString(),
});

/** The whole project for the actor, with its members when the owner shares it. */
export const toProject = ({ row, role, editable }: LoadedProject, members: LabProjectMember[] = []): LabProject => ({
  ...summary(row),
  files: row.files,
  revision: row.revision,
  ownerId: row.ownerId,
  ownerName: row.ownerName,
  editable,
  role,
  collabDocId: row.collabDocId,
  members,
  environment: environmentOf(row),
  git: row.gitRepoId && row.gitRepoName ? { repoId: row.gitRepoId, name: row.gitRepoName } : null,
});

/** What the lab shows of a project's environment: its buttons, its preview and whether its image is ready. */
export function environmentOf(row: ProjectRow): LabProjectEnvironment | null {
  if (!row.environmentVersionId || !row.environmentResolution) return null;
  const { academy } = row.environmentResolution.devcontainer.customizations as {
    academy: { preview: LabProjectEnvironment["preview"]; actions: Record<string, string>; modelBridge?: boolean };
  };
  return {
    environmentId: row.environmentId!,
    versionId: row.environmentVersionId,
    version: row.environmentVersion!,
    title: row.environmentTitle ?? "",
    image: row.environmentResolution.image,
    imageReady: row.environmentImageStatus === "ready",
    preview: academy.preview,
    actions: Object.keys(academy.actions),
    git: row.environmentGit,
    ...(academy.modelBridge ? { modelBridge: true } : {}),
  };
}

/**
 * Owners and editors may change a project; viewers and trainers may read it. A trainer is who
 * teaches the class of the task a learner's copy belongs to: not every
 * person with "teach" in the organisation. Anyone else gets "not found".
 */
export async function loadProject(tx: Tx, actor: LabActor, id: string, write: boolean): Promise<LoadedProject> {
  // In the trash (ADR 0326): hidden by row security in an organisation, left out here for an account's.
  const [row] = await tx<ProjectRow[]>`${projectSelect(tx)} where p.id = ${id} and p.trashed_at is null`;
  if (!row) throw notFound("lab project");
  let role: LoadedProject["role"] | null = null;
  // An account's projects are only ever its own: the name is the signed-in person's.
  if (actor.kind === "account") {
    role = row.accountId === actor.accountId ? "owner" : null;
    row.ownerName = actor.claims.name;
  } else if (row.ownerId === actor.claims.sub) role = "owner";
  else if (row.tenantId) {
    const [m] = await tx<
      { role: "editor" | "viewer" }[]
    >`select role from lab_project_members where project_id = ${id} and user_id = ${actor.claims.sub}`;
    role =
      m?.role ??
      (row.taskId && can(actor.claims, "teach") && (await teachesTaskClass(tx, row.taskId, actor.claims.sub))
        ? "trainer"
        : null);
  }
  const editable = role === "owner" || role === "editor";
  if (!role || (write && !editable)) throw notFound("lab project");
  return { row, role, editable };
}

async function membersOf(tx: Tx, projectId: string): Promise<LabProjectMember[]> {
  return tx<LabProjectMember[]>`
    select m.user_id, u.name, u.email, m.role from lab_project_members m join users u on u.id = m.user_id
    where m.project_id = ${projectId} order by u.name
  `;
}

/** The project for the actor; only the owner of an organisation's project sees its members. */
export async function view(tx: Tx, project: LoadedProject): Promise<LabProject> {
  return toProject(
    project,
    project.role === "owner" && project.row.tenantId ? await membersOf(tx, project.row.id) : [],
  );
}

/** The program of a run and the files beside it; a web project runs in the browser, not here. */
export function programOf(
  language: LabProjectLanguage,
  files: LabFiles,
): { language: LabLanguage; code: string; entry: string; files: Record<string, string> } {
  const run = labRunLanguage(language);
  if (!run) throw new HttpError(400, "lab_runs_in_browser", "web pages run in the browser's preview");
  const entry = labEntryFile[language];
  const { [entry]: code, ...rest } = files;
  if (code === undefined) throw new HttpError(400, "lab_entry_missing", `the program must be in a file named ${entry}`);
  return { language: run, code, entry, files: rest };
}

/** A collaborative document whose map holds the project's files, each a Y.Text. */
export function collabSnapshot(files: LabFiles): Buffer {
  const doc = new Y.Doc();
  const map = doc.getMap<Y.Text>(LAB_COLLAB_FILES);
  for (const [name, text] of Object.entries(files)) {
    const y = new Y.Text();
    y.insert(0, text);
    map.set(name, y);
  }
  return Buffer.from(Y.encodeStateAsUpdate(doc));
}

/** Keeps the files as they are now; past the limit the oldest version goes. */
export async function saveVersion(
  tx: Tx,
  actor: LabActor,
  project: ProjectRow,
  label: string,
): Promise<LabProjectVersion> {
  const user = actor.kind === "user" ? actor.claims.sub : null;
  const [v] = await tx<{ id: string; createdAt: Date }[]>`
    insert into lab_project_versions (tenant_id, project_id, files, label, created_by)
    values (${project.tenantId}, ${project.id}, ${tx.json(project.files)}, ${label}, ${user})
    returning id, created_at
  `;
  await tx`
    delete from lab_project_versions where project_id = ${project.id} and id not in (
      select id from lab_project_versions where project_id = ${project.id} order by created_at desc limit ${MAX_VERSIONS})
      -- A handed-in version stays as long as its submission.
      and id not in (select version_id from lab_task_submissions where project_id = ${project.id} and version_id is not null)
  `;
  return { id: v!.id, label, createdAt: v!.createdAt.toISOString(), createdByName: actor.claims.name };
}
