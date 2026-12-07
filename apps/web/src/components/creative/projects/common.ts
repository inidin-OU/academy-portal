/** What CreativeProjects and its parts share: the window that is open over the projects. */
import type { CreativeProject, CreativeTask } from "@academy/contracts";

/** Which window is open over the projects, if any, and the project or task it edits. */
export type ProjectWindow = { kind: "project"; value?: CreativeProject } | { kind: "task"; task?: CreativeTask } | null;
