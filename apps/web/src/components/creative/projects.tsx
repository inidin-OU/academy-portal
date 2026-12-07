"use client";
import { useCallback, useEffect, useState } from "react";
import type {
  CreativeArtifactKind,
  CreativeMember,
  CreativeProject,
  CreativeProjectDetail,
  CreativeSpace,
  CreativeReviewSummary,
  Kit,
} from "@academy/contracts";
import { CreativeGroups } from "./groups";
import { CreativeProjectKit } from "./kit";
import type { ProjectWindow } from "./projects/common";
import { ProjectPicker, ProjectsHeader } from "./projects/overview";
import { NewWorkCard, ProjectSummary } from "./projects/project";
import { TaskGrid, TaskSubmissions } from "./projects/tasks";
import { ProjectWindows } from "./projects/windows";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The state of CreativeProjects, its loads and its runners. It lives here, in the component's own render,
 * so nothing is lost when a part below is drawn anew.
 */
function useProjectsState(token: string, space: CreativeSpace) {
  const errorText = useErrorText();
  const [projects, setProjects] = useState<CreativeProject[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [data, setData] = useState<CreativeProjectDetail | null>(null);
  const [versions, setVersions] = useState<CreativeReviewSummary[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [taskId, setTaskId] = useState<string | null>(null),
    [kits, setKits] = useState<Kit[]>([]),
    [workTitle, setWorkTitle] = useState(""),
    [workKind, setWorkKind] = useState<CreativeArtifactKind>("whiteboard");
  /** The open window: a project (new or to edit) or a task (new or to edit). */
  const [win, setWin] = useState<ProjectWindow>(null);
  const manage = ["owner", "trainer"].includes(space.myRole) && space.status === "active";
  const author = ["owner", "trainer", "student"].includes(space.myRole) && space.status === "active";
  useEffect(() => {
    let active = true;
    void Promise.all([api.creative(token).projects(space.id), api.creative(token).reviews(space.id)]).then(
      ([p, v]) => {
        if (active) {
          setProjects(p.projects);
          setVersions(v.versions.filter((v) => v.mine));
        }
      },
      (e) => {
        if (active) setError(errorText(e));
      },
    );
    return () => {
      active = false;
    };
  }, [token, space.id, refresh, errorText]);
  useEffect(() => {
    setData(null);
    setTaskId(null);
  }, [token, space.id, selected]);
  useEffect(() => {
    let active = true;
    if (selected)
      void api
        .creative(token)
        .project(space.id, selected)
        .then(
          (d) => {
            if (active) setData(d);
          },
          (e) => {
            if (active) setError(errorText(e));
          },
        );
    return () => {
      active = false;
    };
  }, [token, space.id, selected, refresh, errorText]);
  useEffect(() => {
    let active = true;
    if (manage)
      void api
        .kits(token)
        .list()
        .then(
          (r) => {
            if (active) setKits(r.kits.filter((k) => !k.archived));
          },
          () => {},
        );
    return () => {
      active = false;
    };
  }, [token, manage]);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  /** Like run, for windows: the error goes back to the window, which stays open with it. */
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const apply = (d: CreativeProjectDetail) => {
    setData(d);
    setProjects((p) => p.map((x) => (x.id === d.project.id ? d.project : x)));
  };
  return {
    projects,
    setProjects,
    selected,
    setSelected,
    data,
    versions,
    error,
    busy,
    setRefresh,
    taskId,
    setTaskId,
    kits,
    workTitle,
    setWorkTitle,
    workKind,
    setWorkKind,
    win,
    setWin,
    manage,
    author,
    run,
    act,
    apply,
  };
}

/** A project carries its way of working (ADR 0084), its groups and its kit (ADR 0086). */
export function CreativeProjects({
  token,
  space,
  members,
  onReview,
  onOpenArtifact,
}: {
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
  onReview: (id: string) => void;
  onOpenArtifact: (id: string, kind: CreativeArtifactKind) => void;
}) {
  const { t } = useI18n();
  const {
    projects,
    setProjects,
    selected,
    setSelected,
    data,
    versions,
    error,
    busy,
    setRefresh,
    taskId,
    setTaskId,
    kits,
    workTitle,
    setWorkTitle,
    workKind,
    setWorkKind,
    win,
    setWin,
    manage,
    author,
    run,
    act,
    apply,
  } = useProjectsState(token, space);
  const client = api.creative(token);
  return (
    <section className="space-y-4" aria-label={t("creative.projects.title")}>
      <ProjectsHeader
        busy={busy}
        manage={manage}
        onReload={() => setRefresh((n) => n + 1)}
        onCreate={() => setWin({ kind: "project" })}
      />
      <ProjectWindows
        win={win}
        kits={kits}
        members={members}
        defaultMode={space.defaultWorkMode}
        onClose={() => setWin(null)}
        createProject={(body) =>
          act(async () => {
            const d = await client.createProject(space.id, body);
            setProjects((p) => [d.project, ...p]);
            setSelected(d.project.id);
          })
        }
        updateProject={(p, body) =>
          act(async () =>
            apply(await client.updateProject(space.id, p.id, { ...body, revision: p.revision, archived: p.archived })),
          )
        }
        saveTask={(task, body) =>
          act(async () => {
            if (!data) return;
            apply(
              task
                ? await client.updateCreativeTask(space.id, data.project.id, task.id, {
                    ...body,
                    revision: task.revision,
                    closed: task.closed,
                  })
                : await client.createCreativeTask(space.id, data.project.id, body),
            );
          })
        }
      />
      <ErrorText error={error} />
      <ProjectPicker projects={projects} selected={selected} busy={busy} onSelect={setSelected} />
      {data && (
        <>
          <ProjectSummary
            project={data.project}
            manage={manage}
            busy={busy}
            onEdit={() => setWin({ kind: "project", value: data.project })}
            onToggleArchive={() =>
              void run(async () =>
                apply(
                  await client.updateProject(space.id, data.project.id, {
                    title: data.project.title,
                    briefing: data.project.briefing,
                    dueAt: data.project.dueAt,
                    workMode: data.project.workMode,
                    kitVersionId: data.project.kitVersionId,
                    revision: data.project.revision,
                    archived: !data.project.archived,
                  }),
                ),
              )
            }
            onToggleGallery={() =>
              void run(async () =>
                apply(
                  await client.updateProject(space.id, data.project.id, {
                    title: data.project.title,
                    briefing: data.project.briefing,
                    dueAt: data.project.dueAt,
                    workMode: data.project.workMode,
                    kitVersionId: data.project.kitVersionId,
                    revision: data.project.revision,
                    archived: data.project.archived,
                    galleryOpen: !data.project.galleryOpen,
                  }),
                ),
              )
            }
          />
          {author && !data.project.archived && (
            <NewWorkCard
              project={data.project}
              manage={manage}
              busy={busy}
              title={workTitle}
              kind={workKind}
              onTitle={setWorkTitle}
              onKind={setWorkKind}
              onCreate={() =>
                void run(async () => {
                  const d = await client.createArtifact(space.id, {
                    title: workTitle,
                    kind: workKind,
                    projectId: data.project.id,
                  });
                  setWorkTitle("");
                  onOpenArtifact(d.artifact.id, d.artifact.kind);
                })
              }
            />
          )}
          {data.project.workMode === "groups" && (
            <CreativeGroups
              key={data.project.id}
              token={token}
              space={space}
              members={members}
              projectId={data.project.id}
              manage={manage && !data.project.archived}
            />
          )}
          {data.project.kitVersionId && (
            <CreativeProjectKit
              key={data.project.id + ":" + data.project.kitVersionId}
              token={token}
              space={space}
              projectId={data.project.id}
            />
          )}
          {manage && !data.project.archived && (
            <div>
              <Button variant="secondary" disabled={busy} onClick={() => setWin({ kind: "task" })}>
                {t("creative.projects.addTask")}
              </Button>
            </div>
          )}
          <TaskGrid
            project={data.project}
            tasks={data.tasks}
            manage={manage}
            busy={busy}
            onOpen={(task) => setTaskId(task.id)}
            onEdit={(task) => setWin({ kind: "task", task })}
            onToggleClosed={(task) =>
              void run(async () =>
                apply(
                  await client.updateCreativeTask(space.id, data.project.id, task.id, {
                    title: task.title,
                    description: task.description,
                    dueAt: task.dueAt,
                    reviewerId: task.reviewerId!,
                    revision: task.revision,
                    closed: !task.closed,
                  }),
                ),
              )
            }
          />
          {taskId &&
            data.tasks
              .filter((task) => task.id === taskId)
              .map((task) => (
                <TaskSubmissions
                  key={task.id}
                  task={task}
                  data={data}
                  author={author}
                  busy={busy}
                  versions={versions}
                  onReview={onReview}
                  refresh={() => setRefresh((n) => n + 1)}
                  submit={(body) =>
                    run(async () => apply(await client.submitCreativeTask(space.id, data.project.id, task.id, body)))
                  }
                  withdraw={(s) =>
                    run(async () =>
                      apply(
                        await client.withdrawCreativeSubmission(space.id, data.project.id, task.id, s.id, s.revision),
                      ),
                    )
                  }
                  evaluate={(s, decision, feedback) =>
                    act(async () =>
                      apply(
                        await client.reviewCreativeSubmission(space.id, data.project.id, task.id, s.id, {
                          revision: s.revision,
                          decision,
                          feedback,
                        }),
                      ),
                    )
                  }
                />
              ))}
        </>
      )}
    </section>
  );
}
