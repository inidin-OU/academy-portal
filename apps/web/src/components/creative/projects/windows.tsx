"use client";
/** The project's windows, on their own so the page only says which one is open and what saving does. */
import type {
  CreativeMember,
  CreativeProject,
  CreativeTask,
  CreativeProjectInput,
  CreativeTaskInput,
  CreativeWorkMode,
  Kit,
} from "@academy/contracts";
import { ProjectDialog, TaskDialog } from "../project-forms";
import type { ProjectWindow } from "./common";

/** The project's windows: new or edit project, new or edit task. */
export function ProjectWindows({
  win,
  kits,
  members,
  defaultMode,
  onClose,
  createProject,
  updateProject,
  saveTask,
}: {
  win: ProjectWindow;
  kits: Kit[];
  members: CreativeMember[];
  defaultMode: CreativeWorkMode;
  onClose: () => void;
  createProject: (body: typeof CreativeProjectInput._output) => Promise<void>;
  updateProject: (p: CreativeProject, body: typeof CreativeProjectInput._output) => Promise<void>;
  saveTask: (task: CreativeTask | undefined, body: typeof CreativeTaskInput._output) => Promise<void>;
}) {
  if (!win) return null;
  if (win.kind === "task")
    return (
      <TaskDialog value={win.task} members={members} onClose={onClose} save={(body) => saveTask(win.task, body)} />
    );
  const value = win.value;
  return (
    <ProjectDialog
      value={value}
      kits={kits}
      defaultMode={defaultMode}
      onClose={onClose}
      save={(body) => (value ? updateProject(value, body) : createProject(body))}
    />
  );
}
