/**
 * The settings of logging, stored files (folder, erasure log, encryption at rest) and media work: one part of
 * `Config`.
 */
import { dirname, join, resolve } from "node:path";

/** The settings of logging, stored files and media, as config.ts has parsed them. */
interface FilesEnv {
  NODE_ENV: "development" | "test" | "production";
  LOG_LEVEL: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  STORAGE_DIR: string;
  ERASURE_LOG_FILE?: string;
  FILES_ENCRYPTION?: "on" | "off";
  FILES_KEY_SOURCE: "platform" | "okms";
  FILES_OKMS_ENDPOINT?: string;
  FILES_OKMS_ID?: string;
  FILES_OKMS_KEY_ID?: string;
  FILES_OKMS_CLIENT_CERT?: string;
  FILES_OKMS_CLIENT_KEY?: string;
  FILES_OKMS_TOKEN_FILE?: string;
  MAX_UPLOAD_BYTES: number;
  ORG_DELETE_AFTER_EXPORT_DAYS: number;
  MEDIA_WORKERS: number;
  LIVE_MAX_PUBLISHERS: number;
}

/** A file key in OVHcloud's KMS needs its address, ids and a way to sign in; production encrypts stored files. */
export function checkFiles(parsed: FilesEnv) {
  if (parsed.FILES_KEY_SOURCE === "okms") {
    if (!(parsed.FILES_OKMS_ENDPOINT && parsed.FILES_OKMS_ID && parsed.FILES_OKMS_KEY_ID))
      throw new Error("FILES_KEY_SOURCE=okms needs FILES_OKMS_ENDPOINT, FILES_OKMS_ID and FILES_OKMS_KEY_ID");
    if (!parsed.FILES_OKMS_TOKEN_FILE && !(parsed.FILES_OKMS_CLIENT_CERT && parsed.FILES_OKMS_CLIENT_KEY))
      throw new Error(
        "FILES_KEY_SOURCE=okms needs FILES_OKMS_CLIENT_CERT with FILES_OKMS_CLIENT_KEY, or FILES_OKMS_TOKEN_FILE",
      );
  }
  if (parsed.NODE_ENV === "production" && parsed.FILES_ENCRYPTION === "off")
    throw new Error("FILES_ENCRYPTION=off isn't allowed in production: stored files are encrypted at rest (ADR 0448)");
}

/** `logLevel` to `liveMaxPublishers`: logging, the stored files and the limits of uploads and media work. */
export function fileSettings(parsed: FilesEnv) {
  return {
    logLevel: parsed.LOG_LEVEL,
    storageDir: parsed.STORAGE_DIR,
    erasureLogFile:
      parsed.ERASURE_LOG_FILE ?? join(dirname(resolve(parsed.STORAGE_DIR)), "erasure-log", "erasures.jsonl"),
    /** Stored files encrypted at rest (ADR 0448), and what wraps their file key. */
    files: {
      encrypted: (parsed.FILES_ENCRYPTION ?? (parsed.NODE_ENV === "production" ? "on" : "off")) === "on",
      keySource: parsed.FILES_KEY_SOURCE,
      okms:
        parsed.FILES_KEY_SOURCE === "okms"
          ? {
              endpoint: parsed.FILES_OKMS_ENDPOINT!,
              okmsId: parsed.FILES_OKMS_ID!,
              keyId: parsed.FILES_OKMS_KEY_ID!,
              clientCert: parsed.FILES_OKMS_CLIENT_CERT ?? null,
              clientKey: parsed.FILES_OKMS_CLIENT_KEY ?? null,
              tokenFile: parsed.FILES_OKMS_TOKEN_FILE ?? null,
            }
          : null,
    },
    maxUploadBytes: parsed.MAX_UPLOAD_BYTES,
    orgDeleteAfterExportDays: parsed.ORG_DELETE_AFTER_EXPORT_DAYS,
    mediaWorkers: parsed.MEDIA_WORKERS,
    liveMaxPublishers: parsed.LIVE_MAX_PUBLISHERS,
  };
}
