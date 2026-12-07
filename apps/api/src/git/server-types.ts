/** What the Git server is given and answers (ADR 0188, 0195). */
import type { Readable } from "node:stream";

export interface GitServerConfig {
  server: "off" | "local" | "container";
  root: string;
  container: string;
  docker: string;
  /** The Git gate's socket in container mode (ADR 0265); null: docker directly. */
  gate?: string | null;
}

/** What the platform's hook checks before a push lands (infra/git/hooks/pre-receive). */
export interface PushLimits {
  /** Bytes the push may bring: what is left of the repository's and the person's limit. */
  roomBytes: number;
  fileBytes: number;
  maxRefs: number;
}

export interface SmartHttpRequest {
  repoId: string;
  /** info/refs, git-upload-pack or git-receive-pack. */
  service: "info/refs" | "git-upload-pack" | "git-receive-pack";
  method: "GET" | "POST";
  query: string;
  contentType: string | undefined;
  contentEncoding: string | undefined;
  /** The client's Git-Protocol header (version=2). */
  protocol: string | undefined;
  body: Readable | null;
  /** Who pushes, for git's reflog; set means the request may push. */
  pusher: string | null;
  limits: PushLimits;
}

/** What a session's pushes did to the repository (ADR 0195): refs that changed, refs refused and why. */
export interface BundleOutcome {
  updated: { ref: string; kind: "new" | "fast-forward" | "forced" | "deleted" }[];
  rejected: { ref: string; reason: string }[];
  /** What the platform's checks said (the hook's lines). */
  message: string;
}

export interface SmartHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: Readable;
}
