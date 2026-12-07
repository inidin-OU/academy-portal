import type { Duplex } from "node:stream";
import type { TerminalSession } from "./sandbox.js";

/**
 * Sessions on a lab node (ADR 0184), as the API sees them: a container of the environment's image that
 * lives while its person works, on a node (its own repository, Academy-lab-node, ADR 0497). Files go in
 * and come back through the node. The node's DockerSessionHost implements SessionHost; the API's tests
 * have a stand-in for it.
 */

export interface SessionService {
  name: string;
  init: string;
  start: string;
  ready?: string;
  dump?: string;
  restore?: string;
}

export interface SessionSpec {
  id: string;
  image: string;
  cpus: number;
  memoryMb: number;
  diskMb: number;
  services: SessionService[];
  files: Record<string, string>;
  /** A saved state to bring back first: services' dumps and binary files (ADR 0187). */
  state?: Buffer;
  /** The model bridge (ADR 0548): the node keeps a relay in the session for its model. */
  modelBridge?: boolean;
}

export interface ExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export interface SessionHost {
  start(spec: SessionSpec): Promise<void>;
  stop(id: string): Promise<void>;
  /** A command line for sh in the session (an action's button), with a time limit. */
  exec(id: string, command: string, timeoutMs: number): Promise<ExecResult>;
  /**
   * A program with its arguments in the session, no shell in between (ADR 0558), with a time limit. Every node of
   * protocol 3 has it; the tests' stand-ins only where they need it.
   */
  execArgv?(id: string, argv: readonly string[], timeoutMs: number): Promise<ExecResult>;
  /** A shell (or a command) with a terminal of its own. */
  shell(id: string, opts: { cols: number; rows: number; command?: string }): Promise<TerminalSession>;
  /** The project's text files as they are in the session (data, packages and hidden folders left out). */
  readFiles(id: string): Promise<Record<string, string>>;
  writeFiles(id: string, files: Record<string, string>, removed: string[]): Promise<void>;
  /** Sessions this node runs now. */
  list(): Promise<string[]>;
  /** The session's data as a saved state (ADR 0187): its services' dumps and the binary files the project can't hold. */
  saveState(id: string, services: SessionService[]): Promise<Buffer>;
  /** A connection to a port on the session's own loopback, for its preview (ADR 0186). */
  tunnel(id: string, port: number): Promise<Duplex>;
  /** Git (ADR 0195): the repository's bundle (none: empty) becomes origin; a fresh working folder gets its main branch. */
  gitIn?(id: string, bundle: Buffer | null, who: { name: string; email: string }): Promise<ExecResult>;
  /** What was pushed to origin, as one bundle; null when origin holds nothing. */
  gitOut?(id: string): Promise<Buffer | null>;
}
