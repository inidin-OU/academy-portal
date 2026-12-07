import { z } from "zod";
import type { LabProjectEnvironment } from "./lab-sessions";
import {
  LAB_HTTP_MAX_REQUESTS,
  LabHttpRequest,
  LabIoTest,
  labLanguages,
  labUnitTestLanguages,
  type LabLanguage,
  type LabTestResult,
} from "./collab";

// ── Lab projects: code saved on the server, with versions (ADR 0104) ──────

/**
 * A project is a web page (HTML, CSS, JavaScript, previewed in the browser), code the sandbox runs, or a
 * workplace lab (ADR 0549): scenario files for the workplace app, only in its lab environment, never run alone.
 */
export const labProjectLanguages = ["web", ...labLanguages, "workplace"] as const;
/** The project languages one may pick without a lab environment (a workplace lab comes only with its environment). */
export const labPlainProjectLanguages = ["web", ...labLanguages] as const;
export const LabPlainProjectLanguage = z.enum(labPlainProjectLanguages);

export const LabProjectLanguage = z.enum(labProjectLanguages);
export type LabProjectLanguage = z.infer<typeof LabProjectLanguage>;

/** The file a project starts from: the page of a web project, the program the sandbox runs. */
export const labEntryFile: Record<LabProjectLanguage, string> = {
  web: "index.html",
  python: "main.py",
  javascript: "main.js",
  go: "main.go",
  java: "Main.java",
  powershell: "main.ps1",
  php: "index.php",
  cobol: "main.cob",
  workplace: "scenarios/szenario.yaml",
};

/**
 * A file's name, in up to three folders (`public/css/style.css`): each part starts with a letter,
 * digit or _, or with one dot before one (`.gitignore`, `.vscode/settings.json`, ADR 0505), so no part
 * is `.` or `..`; 99 characters at most, as a tar header holds them. A dot never starts the names the
 * sandbox keeps for itself: the session's Git history, data, home and packages, and a run's own files.
 */
export const LAB_FILE_NAME =
  /^(?=.{1,99}$)(?:(?:\.(?!(?:git|data|home|venv|stdin|exit|ms|o|e|report)(?:\/|$)))?[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\/){0,3}(?:\.(?!(?:git|data|home|venv|stdin|exit|ms|o|e|report)$))?[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
export const LAB_MAX_FILES = 30;
export const LAB_MAX_BYTES = 512 * 1024;

/** A project's files: names with up to three folders, text only, at most 30 files and 512 KB together. */
export const LabFiles = z.record(z.string().regex(LAB_FILE_NAME), z.string().max(200_000)).superRefine((files, ctx) => {
  const names = Object.keys(files);
  if (names.length > LAB_MAX_FILES) ctx.addIssue({ code: "custom", message: `at most ${LAB_MAX_FILES} files` });
  const bytes = Object.values(files).reduce((n, text) => n + new TextEncoder().encode(text).length, 0);
  if (bytes > LAB_MAX_BYTES) ctx.addIssue({ code: "custom", message: "the files are larger than 512 KB together" });
});
export type LabFiles = z.infer<typeof LabFiles>;

/** What a new project holds, so it runs (or shows a page) at once. */
export function labStarterFiles(language: LabProjectLanguage): LabFiles {
  switch (language) {
    case "web":
      return {
        "index.html":
          '<!doctype html>\n<html lang="de">\n<head>\n  <meta charset="utf-8">\n  <title>Meine Seite</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hallo!</h1>\n  <button id="knopf">Klick mich</button>\n  <script src="app.js"></script>\n</body>\n</html>\n',
        "style.css":
          "body {\n  font-family: system-ui, sans-serif;\n  margin: 2rem;\n}\n\nh1 {\n  color: #2563eb;\n}\n",
        "app.js":
          'document.getElementById("knopf").addEventListener("click", () => {\n  console.log("Geklickt!");\n  document.querySelector("h1").textContent = "Hallo, Web!";\n});\n',
      };
    case "python":
      return { "main.py": 'print("Hallo, Welt!")\n' };
    case "javascript":
      return { "main.js": 'console.log("Hallo, Welt!");\n' };
    case "go":
      return { "main.go": 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hallo, Welt!")\n}\n' };
    case "java":
      return {
        "Main.java":
          'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hallo, Welt!");\n    }\n}\n',
      };
    case "powershell":
      return { "main.ps1": 'Write-Output "Hallo, Welt!"\n' };
    case "php":
      return { "index.php": '<?php\n\necho "Hallo, Welt!\\n";\n' };
    case "cobol":
      // GnuCOBOL's default, the fixed format: code from column 8 (ADR 0521).
      return {
        "main.cob":
          '       IDENTIFICATION DIVISION.\n       PROGRAM-ID. HALLO.\n       PROCEDURE DIVISION.\n           DISPLAY "Hallo, Welt!"\n           STOP RUN.\n',
      };
    case "workplace":
      // A scenario of its own that starts from the image's first template (ADR 0549).
      return {
        "scenarios/szenario.yaml":
          "# Ein eigenes Szenario des Arbeitsplatz-Labors. Es übernimmt alles aus der Vorlage\n# 01-posteingang.yaml und ändert nur, was hier steht. Prüfen: Knopf „Szenario prüfen“.\nextends: 01-posteingang.yaml\ntitle: Mein Szenario\nharness: H4\n",
      };
  }
}

/** The folder PHP's web server serves: `public/` when the project has one, else the project itself. */
export const labPhpDocroot = (files: Record<string, unknown>): string =>
  Object.keys(files).some((name) => name.startsWith("public/")) ? "public" : ".";

/** The sandbox language of a project, or null for a web project (it runs in the browser) and a workplace lab (its session). */
export const labRunLanguage = (language: LabProjectLanguage): LabLanguage | null =>
  language === "web" || language === "workplace" ? null : language;

export interface LabProjectSummary {
  id: string;
  title: string;
  language: LabProjectLanguage;
  /** Set for a learner's copy of a class task. */
  taskId: string | null;
  taskTitle: string | null;
  /** Set for a trainer's project to try an environment of the organisation (ADR 0198). */
  probeOf: string | null;
  updatedAt: string;
}

export type LabProjectRole = "owner" | "editor" | "viewer";

export interface LabProjectMember {
  userId: string;
  name: string;
  email: string;
  role: Exclude<LabProjectRole, "owner">;
}

export interface LabProject extends LabProjectSummary {
  files: LabFiles;
  /** Saving sends the revision it started from; another device's save in between is a conflict. */
  revision: number;
  /** Null for a free learner's project (it belongs to their platform account). */
  ownerId: string | null;
  ownerName: string;
  /** Whether the viewer may change it (its owner or an editor); trainers see a learner's task copy read-only. */
  editable: boolean;
  role: LabProjectRole | "trainer";
  /** Set once the project is shared: it is then edited together through this collaborative document. */
  collabDocId: string | null;
  /** Who it is shared with (the owner sees them). */
  members: LabProjectMember[];
  /** Set for a project in a lab environment: it runs in a session (ADR 0184). */
  environment: LabProjectEnvironment | null;
  /** The repository its sessions clone and push to (ADR 0195). */
  git: { repoId: string; name: string } | null;
}

/** Shares a project with someone of the organisation (ADR 0107). */
export const ShareLabProjectRequest = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  role: z.enum(["editor", "viewer"]).default("editor"),
});
export type ShareLabProjectRequest = z.input<typeof ShareLabProjectRequest>;

/** The collaborative document of a shared project keeps its files in this map: file name → Y.Text. */
export const LAB_COLLAB_FILES = "files";

export const CreateLabProjectRequest = z
  .object({
    title: z.string().trim().min(1).max(200),
    language: LabProjectLanguage,
    files: LabFiles.optional(),
    /** A project in a lab environment (ADR 0184): it runs in a session; its language is the environment's. */
    environmentId: z.uuid().optional(),
  })
  .refine((p) => p.language !== "workplace" || !!p.environmentId, {
    path: ["language"],
    message: "a workplace lab comes with its lab environment",
  });
export type CreateLabProjectRequest = z.input<typeof CreateLabProjectRequest>;

export const UpdateLabProjectRequest = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  /** An exercise holds up to 30 files and 512 KB, a project in an environment up to 500 and 10 MB (checked by the server). */
  files: z.record(z.string().regex(LAB_FILE_NAME), z.string().max(1024 * 1024)).optional(),
  revision: z.number().int().min(1),
});
export type UpdateLabProjectRequest = z.input<typeof UpdateLabProjectRequest>;

export interface LabProjectVersion {
  id: string;
  label: string;
  createdAt: string;
  createdByName: string;
}

export const CreateLabVersionRequest = z.object({ label: z.string().trim().max(200).default("") });
export type CreateLabVersionRequest = z.input<typeof CreateLabVersionRequest>;

export const RunLabProjectRequest = z.object({
  stdin: z.string().max(100_000).optional(),
  /** Pages to request from the project's web server (PHP projects only). */
  http: z.array(LabHttpRequest).min(1).max(LAB_HTTP_MAX_REQUESTS).optional(),
});
export type RunLabProjectRequest = z.input<typeof RunLabProjectRequest>;

/** Runs code that isn't a saved project (a Creative Space code tile): the files and the program to start. */
export const RunLabFilesRequest = z.object({
  language: LabPlainProjectLanguage,
  files: LabFiles,
  stdin: z.string().max(100_000).optional(),
});
export type RunLabFilesRequest = z.input<typeof RunLabFilesRequest>;

// ── Coding tasks for a class ──────────────────────────────────────────────

/** auto: the tests decide; trainer: the trainer decides; both: tests as a first check, the trainer decides. */
export const LabTaskReview = z.enum(["auto", "trainer", "both"]);
export type LabTaskReview = z.infer<typeof LabTaskReview>;

export const LabTaskContent = z
  .object({
    title: z.string().trim().min(1).max(200),
    instructions: z.string().max(20_000).default(""),
    language: LabProjectLanguage,
    /** Each learner's copy starts with these files. */
    starter: LabFiles.default({}),
    /** Hidden unit tests (Python and JavaScript), as in lab lessons. */
    tests: z.string().max(50_000).default(""),
    /** Hidden input/output tests, for every language but web. */
    ioTests: z.array(LabIoTest).max(20).default([]),
    timeoutMs: z.number().int().min(500).max(30_000).default(5000),
    review: LabTaskReview.default("trainer"),
    dueAt: z.iso.datetime({ offset: true }).nullable().default(null),
    /** A lab environment (ADR 0198): each learner's copy runs in a session of its latest version; the language is the environment's. */
    environmentId: z.uuid().nullable().default(null),
  })
  .superRefine((t, ctx) => {
    if (t.language === "workplace" && !t.environmentId)
      ctx.addIssue({ code: "custom", path: ["language"], message: "a workplace lab comes with its lab environment" });
    const runs = labRunLanguage(t.language);
    const unit = !!runs && labUnitTestLanguages.includes(runs);
    if (!unit && t.tests.trim() !== "")
      ctx.addIssue({ code: "custom", path: ["tests"], message: "unit tests exist for Python and JavaScript only" });
    if (t.language === "web" && t.ioTests.length)
      ctx.addIssue({ code: "custom", path: ["ioTests"], message: "web pages have no input/output tests" });
    if (t.language === "workplace" && t.ioTests.length)
      ctx.addIssue({ code: "custom", path: ["ioTests"], message: "a workplace lab has no input/output tests" });
    if (t.language === "web" && t.review !== "trainer")
      ctx.addIssue({ code: "custom", path: ["review"], message: "web pages are reviewed by the trainer" });
    if (t.review !== "trainer" && t.tests.trim() === "" && t.ioTests.length === 0)
      ctx.addIssue({ code: "custom", path: ["review"], message: "checking by tests needs tests" });
  });
export type LabTaskContent = z.input<typeof LabTaskContent>;

export interface LabTask {
  id: string;
  classId: string;
  title: string;
  instructions: string;
  language: LabProjectLanguage;
  starter: LabFiles;
  tests: string;
  ioTests: LabIoTest[];
  timeoutMs: number;
  review: LabTaskReview;
  dueAt: string | null;
  createdAt: string;
  /** The environment its copies run in (ADR 0198), with the version pinned. */
  environment: { environmentId: string; title: string; version: number } | null;
  /** Learners in the class, and how many handed in / were decided. */
  learners: number;
  submitted: number;
  decided: number;
}

/**
 * A class's lab settings (ADR 0215): the lab hours each participant has for its tasks that run in
 * an environment, set by its trainers. null: no limit (an organisation's nodes are its own).
 * The workplace lab's agent (ADR 0550) has cost limits in euros, per session and per learner and day;
 * null: the platform's defaults (LAB_AI_DEFAULT_LIMITS).
 */
export interface ClassLabSettings {
  hoursPerLearner: number | null;
  aiSessionEur: number | null;
  aiDayEur: number | null;
}
const aiEur = z.number().min(0.01).max(1000).nullable();
/** Settings left out stay as they are. */
export const SetClassLabSettingsRequest = z.object({
  hoursPerLearner: z.number().min(0.5).max(1000).nullable().optional(),
  aiSessionEur: aiEur.optional(),
  aiDayEur: aiEur.optional(),
});
export type SetClassLabSettingsRequest = z.input<typeof SetClassLabSettingsRequest>;

export type LabSubmissionStatus = "submitted" | "passed" | "failed" | "returned";

/** A trainer's comment on a line of a handed-in file (ADR 0107). */
export interface LabSubmissionComment {
  id: string;
  file: string;
  line: number;
  body: string;
  authorName: string;
  createdAt: string;
}

export const AddLabCommentRequest = z.object({
  file: z.string().regex(LAB_FILE_NAME),
  line: z.number().int().min(1).max(100_000),
  body: z.string().trim().min(1).max(5000),
});
export type AddLabCommentRequest = z.input<typeof AddLabCommentRequest>;

export interface LabTaskSubmission {
  id: string;
  taskId: string;
  userId: string;
  userName: string;
  attempt: number;
  status: LabSubmissionStatus;
  /** The tests' outcome (null while they run, or when the task has none). */
  autoScore: number | null;
  autoPassed: boolean | null;
  tests: LabTestResult[];
  testsRunning: boolean;
  feedback: string;
  gradedByName: string | null;
  gradedAt: string | null;
  submittedAt: string;
  /** The files as handed in. */
  files: LabFiles | null;
  comments: LabSubmissionComment[];
}

/** A task as a learner sees it: no tests, only how many there are, and where they stand. */
export interface LearnerLabTask {
  id: string;
  classId: string;
  className: string;
  title: string;
  instructions: string;
  language: LabProjectLanguage;
  testCount: number;
  timeoutMs: number;
  review: LabTaskReview;
  dueAt: string | null;
  overdue: boolean;
  projectId: string | null;
  submission: LabTaskSubmission | null;
}

export interface LabTaskOverviewRow {
  userId: string;
  name: string;
  projectId: string | null;
  workedAt: string | null;
  submission: LabTaskSubmission | null;
}

export const GradeLabSubmissionRequest = z.object({
  decision: z.enum(["pass", "fail", "return"]),
  feedback: z.string().max(20_000).default(""),
});
export type GradeLabSubmissionRequest = z.input<typeof GradeLabSubmissionRequest>;

// ── Interactive terminal (ADR 0107) ───────────────────────────────────────

/**
 * `/v1/lab-terminal` (WebSocket): the first frame authenticates and names the project; then the
 * client sends keystrokes as `input` frames and receives the terminal's output as binary frames.
 */
export const LabTerminalAuthFrame = z.object({
  op: z.literal("auth"),
  token: z.string(),
  /** The learning app's proof of its device key for this socket's address (ADR 0388). */
  dpop: z.string().max(4096).optional(),
  projectId: z.uuid(),
  cols: z.number().int().min(20).max(400).default(100),
  rows: z.number().int().min(5).max(200).default(30),
});
export const LabTerminalInputFrame = z.object({ op: z.literal("input"), data: z.string().max(16_384) });
export type LabTerminalServerFrame =
  | { op: "ready" }
  | { op: "exit"; code: number | null; reason: "done" | "timeout" | "idle" | "output" | "closed" }
  | { op: "error"; code: string; message: string };

/** How long a terminal may stay open, and without any input. */
export const LAB_TERMINAL_MAX_MS = 10 * 60_000;
export const LAB_TERMINAL_IDLE_MS = 3 * 60_000;
