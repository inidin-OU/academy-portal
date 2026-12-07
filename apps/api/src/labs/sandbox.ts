import { type LabHttpRequest, type LabHttpResponse, type LabLanguage, type LabTestResult } from "@academy/contracts";

export interface SandboxRequest {
  language: LabLanguage;
  code: string;
  /** Hidden tests; without them the code is just run. */
  tests?: string;
  /** Standard input of the program. */
  stdin?: string;
  /** The file name of `code` in a free run (a project's own name for it); unit tests always use the usual one. */
  entry?: string;
  /** A project's other files, beside the program. */
  files?: Record<string, string>;
  timeoutMs: number;
  /** Pages to request from the project's web server instead of running the program (PHP only, ADR 0177). */
  http?: LabHttpRequest[];
  /** The organisation the work belongs to: its own nodes run it when it has some (ADR 0182). */
  owner?: string | null;
  /** An environment's image instead of the language's (ADR 0183): `academy-env/<hash>:latest`. */
  image?: string;
  /** Free learners' code (ADR 0215): only nodes apart from the platform's own server take it. */
  remoteOnly?: boolean;
}

export interface SandboxResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  /** Per-test outcomes when tests were given; a harness failure yields one failed pseudo-test. */
  tests: LabTestResult[];
  /** The web server's answers, when pages were requested. */
  http?: LabHttpResponse[];
}

/** A program run in a terminal: a person types while it runs (ADR 0107). */
export interface TerminalRequest {
  language: LabLanguage;
  code: string;
  entry: string;
  files: Record<string, string>;
  cols: number;
  rows: number;
  maxMs: number;
  /** As for runs: the organisation whose nodes run it, when it has its own. */
  owner?: string | null;
  /** As for runs: an environment's image instead of the language's. */
  image?: string;
  /** As for runs: free learners' terminals only on remote nodes. */
  remoteOnly?: boolean;
}

export interface TerminalSession {
  /** Keystrokes for the program. */
  input(data: string): void;
  onData(listener: (chunk: Buffer) => void): void;
  /** Ends it at once. */
  kill(): void;
  /** The program's exit code once it has ended (null when it was killed). */
  done: Promise<number | null>;
}

/** An environment's image to build, and the smoke test it must pass (ADR 0183). */
export interface BuildRequest {
  hash: string;
  image: string;
  dockerfile: string;
  smoke: string[];
}

export interface BuildResult {
  ok: boolean;
  /** The end of the build's and the smoke test's output. */
  log: string;
}

/** Environment images are named by their hash. */
export const ENV_IMAGE_NAME = /^academy-env\/[0-9a-f]{16}:latest$/;

export interface Sandbox {
  /** The languages this sandbox can run right now. */
  languages(): Promise<LabLanguage[]>;
  /** Only container sandboxes build environment images. */
  build?(req: BuildRequest): Promise<BuildResult>;
  /** The environment images it has. */
  images?(): Promise<string[]>;
  execute(req: SandboxRequest): Promise<SandboxResult>;
  /** Only sandboxes that can give a program a terminal of its own have this. */
  terminal?(req: TerminalRequest): Promise<TerminalSession>;
}
