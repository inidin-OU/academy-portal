/**
 * The module state of Content Credentials in one place, so every part reads and changes the same values: the loaded
 * library, the signer and its key, why the last signer failed, missed time-stamps, key sources, trust anchors, and
 * who keeps the log lines.
 */
import type { KeySource } from "./key-source.js";
import { generatorName } from "./names.js";
import type {
  AiMediaInfo,
  C2pa,
  ContentCredentialsConfig,
  ContentCredentialsLine,
  CredentialsSeen,
  Signing,
} from "./provenance-types.js";

/** The state the parts share. One object, as an imported `let` can't be assigned from another module. */
export const c2pa: {
  /** The library, once loaded, and the C2PA_LIBRARY_PATH it was loaded from. */
  loaded: Promise<C2pa | null> | null;
  loadedFrom: string | undefined;
  /** The signer, made once per key and certificate, and the key it was made for. */
  signing: Promise<Signing | { reason: string }> | null;
  signingKey: string;
  /** Counts the signers made, so a failed proof only forgets its own. */
  attempt: number;
  /** How many files were signed without the time-stamp that was asked for, since the start. */
  timeStampsMissed: number;
  /** Why the last attempt to load the signer gave none. */
  lastError: string | null;
} = {
  loaded: null,
  loadedFrom: undefined,
  signing: null,
  signingKey: "",
  attempt: 0,
  timeStampsMissed: 0,
  lastError: null,
};

/** The key sources, one per KMS key the settings name. */
export const sources = new Map<string, KeySource>();
/** The trust anchors as PEM, by the file they were read from (null: the C2PA trust list). */
export const anchors = new Map<string | null, string>();

let recorder: ((line: ContentCredentialsLine) => void) | null = null;
/** Who keeps the lines (the API: its database); null: nobody, as in the signer's container and in tests. */
export const recordContentCredentials = (keep: ((line: ContentCredentialsLine) => void) | null): void => {
  recorder = keep;
};
/** What a log line says of one file, besides the settings it was marked under. */
export interface LineFacts {
  info: AiMediaInfo;
  mediaType: string | null;
  bytes: number;
  came: CredentialsSeen | null;
  outcome: ContentCredentialsLine["outcome"];
  reason: string | null;
}
/** Hands the line for one file to the recorder, where there is one. */
export function record(config: ContentCredentialsConfig, line: LineFacts): void {
  if (!recorder) return;
  const c = config.contentCredentials;
  try {
    recorder({
      kind: line.info.kind,
      generator: generatorName(line.info.generator),
      mediaType: line.mediaType,
      bytes: line.bytes,
      came: line.came,
      outcome: line.outcome,
      reason: line.reason,
      mode: c.mode ?? "test",
      keySource: c.okms ? "okms" : c.transit ? "transit" : "file",
    });
  } catch {
    // Keeping a line never fails the file it is about.
  }
}

/** Keeps a failure for the status page and returns the same reason to the caller that encountered it. */
export const fail = (why: string): { reason: string } => {
  const reason = why.slice(0, 500);
  c2pa.lastError = reason;
  return { reason };
};

/** Why the last attempt to load the signer gave none, for the console (ADR 0364). */
export const contentCredentialsError = (): string | null => c2pa.lastError;

/** How many files were signed without the time-stamp that was asked for, since the start (for the status pages). */
export const timeStampsMissedCount = (): number => c2pa.timeStampsMissed;

/** For tests: forget the library, the signer and the trust anchors, so the next call reads the settings again. */
export const resetContentCredentials = () => {
  c2pa.signing = null;
  c2pa.signingKey = "";
  c2pa.loaded = null;
  anchors.clear();
  sources.clear();
};
