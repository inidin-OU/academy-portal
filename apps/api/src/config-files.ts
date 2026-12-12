/**
 * The settings of logging, stored files (folder, erasure log, encryption at rest) and media work: one part of
 * `Config`.
 */
import { dirname, join, resolve } from "node:path";
import type { OkmsConnection } from "./crypto/okms.js";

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
  TENANT_KEY_SOURCE: "platform" | "okms";
  TENANT_OKMS_KEY_ID?: string;
  MAX_UPLOAD_BYTES: number;
  ORG_DELETE_AFTER_EXPORT_DAYS: number;
  MEDIA_WORKERS: number;
  LIVE_MAX_PUBLISHERS: number;
}

/** A KMS connection needs its address, ids and a way to sign in: `setting` names what asked for it. */
function checkOkms(parsed: FilesEnv, setting: string, keyId: string | undefined, keyName: string) {
  if (!(parsed.FILES_OKMS_ENDPOINT && parsed.FILES_OKMS_ID && keyId))
    throw new Error(`${setting}=okms needs FILES_OKMS_ENDPOINT, FILES_OKMS_ID and ${keyName}`);
  if (!parsed.FILES_OKMS_TOKEN_FILE && !(parsed.FILES_OKMS_CLIENT_CERT && parsed.FILES_OKMS_CLIENT_KEY))
    throw new Error(
      `${setting}=okms needs FILES_OKMS_CLIENT_CERT with FILES_OKMS_CLIENT_KEY, or FILES_OKMS_TOKEN_FILE`,
    );
}

/** The file key's and the tenant keys' KMS connections are complete; production encrypts stored files. */
export function checkFiles(parsed: FilesEnv) {
  if (parsed.FILES_KEY_SOURCE === "okms")
    checkOkms(parsed, "FILES_KEY_SOURCE", parsed.FILES_OKMS_KEY_ID, "FILES_OKMS_KEY_ID");
  if (parsed.TENANT_KEY_SOURCE === "okms")
    checkOkms(
      parsed,
      "TENANT_KEY_SOURCE",
      parsed.TENANT_OKMS_KEY_ID ?? parsed.FILES_OKMS_KEY_ID,
      "TENANT_OKMS_KEY_ID (or FILES_OKMS_KEY_ID)",
    );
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
      okms: parsed.FILES_KEY_SOURCE === "okms" ? okmsConnection(parsed, parsed.FILES_OKMS_KEY_ID!) : null,
    },
    /** What wraps the organisations' platform-managed data keys (ADR 0618): null for the master key. */
    tenantKeys: {
      source: parsed.TENANT_KEY_SOURCE,
      okms:
        parsed.TENANT_KEY_SOURCE === "okms"
          ? okmsConnection(parsed, (parsed.TENANT_OKMS_KEY_ID ?? parsed.FILES_OKMS_KEY_ID)!)
          : null,
    },
    maxUploadBytes: parsed.MAX_UPLOAD_BYTES,
    orgDeleteAfterExportDays: parsed.ORG_DELETE_AFTER_EXPORT_DAYS,
    mediaWorkers: parsed.MEDIA_WORKERS,
    liveMaxPublishers: parsed.LIVE_MAX_PUBLISHERS,
  };
}

/** The KMS connection of the FILES_OKMS_* settings, with the service key `keyId`. */
function okmsConnection(parsed: FilesEnv, keyId: string): OkmsConnection {
  return {
    endpoint: parsed.FILES_OKMS_ENDPOINT!,
    okmsId: parsed.FILES_OKMS_ID!,
    keyId,
    clientCert: parsed.FILES_OKMS_CLIENT_CERT ?? null,
    clientKey: parsed.FILES_OKMS_CLIENT_KEY ?? null,
    tokenFile: parsed.FILES_OKMS_TOKEN_FILE ?? null,
  };
}
