/**
 * The platform's keys, this cell and the other cells, and the public addresses (web app, console, passkeys, a
 * move of the host names, the learning app's links): one part of `Config`.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { hostMoveOf, passkeysOf } from "./config-host-move.js";

/** The settings of the keys, the cells and the public addresses, as config.ts has parsed them. */
interface AddressesEnv {
  NODE_ENV: "development" | "test" | "production";
  KMS_MASTER_KEY?: string;
  CONSOLE_KMS_KEY?: string;
  CELL_ID: string;
  REGION: string;
  PUBLIC_API_URL: string;
  CELLS: string;
  PUBLIC_WEB_URL: string;
  ADMIN_CONSOLE_URL?: string;
  PLATFORM_TIME_ZONE: string;
  PASSKEY_RP_ID?: string;
  PASSKEY_ORIGINS?: string;
  PASSKEY_LEGACY_RP_ID?: string;
  LEGACY_API_URL?: string;
  HOSTS_MOVED_AT?: string;
  LEARNING_APP_ANDROID_PACKAGE?: string;
  LEARNING_APP_ANDROID_CERT_SHA256?: string;
  LEARNING_APP_IOS_APP_IDS?: string;
  PORTAL_WEB_PORT: number;
}

/** Production has both keys of its own: the platform's and the console's. */
export function checkKeys(parsed: AddressesEnv) {
  if (parsed.NODE_ENV === "production" && !parsed.KMS_MASTER_KEY) {
    throw new Error("KMS_MASTER_KEY must be set in production");
  }
  if (parsed.NODE_ENV === "production" && !parsed.CONSOLE_KMS_KEY) {
    throw new Error("CONSOLE_KMS_KEY must be set in production (ADR 0442, 0481: the console's key file)");
  }
}

/**
 * The console's address when ADMIN_CONSOLE_URL isn't set, as the installers lay the hosts out: admin.<base>
 * beside portal.<base> (portal.academy.example.com → admin.academy.example.com), else admin.<the web app's host>.
 */
export function adminConsoleOf(webUrl: string): string {
  const u = new URL(webUrl);
  u.hostname = `admin.${u.hostname.replace(/^portal\./, "")}`;
  return u.origin;
}

/** `kmsMasterKey` to `publicCatalogOrg`: the keys, the cells and every public address of this installation. */
export function addressSettings(parsed: AddressesEnv) {
  return {
    kmsMasterKey: parsed.KMS_MASTER_KEY
      ? Buffer.from(parsed.KMS_MASTER_KEY, "base64")
      : createHash("sha256").update("academy-dev-kms-master-key").digest(),
    /** The console's own key (ADR 0442); the development one is the console's development default too. */
    consoleKmsKey: parsed.CONSOLE_KMS_KEY
      ? Buffer.from(parsed.CONSOLE_KMS_KEY, "base64")
      : createHash("sha256").update("academy-dev-console-kms-key").digest(),
    cell: { id: parsed.CELL_ID, region: parsed.REGION, apiUrl: parsed.PUBLIC_API_URL },
    cells: parseCells(parsed.CELLS),
    webUrl: parsed.PUBLIC_WEB_URL,
    adminConsoleUrl: (parsed.ADMIN_CONSOLE_URL ?? adminConsoleOf(parsed.PUBLIC_WEB_URL)).replace(/\/+$/, ""),
    passkeys: passkeysOf(parsed),
    hostMove: hostMoveOf(parsed),
    learningApp: {
      androidPackage: parsed.LEARNING_APP_ANDROID_PACKAGE,
      androidCertSha256: (parsed.LEARNING_APP_ANDROID_CERT_SHA256 ?? "")
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
      iosAppIds: (parsed.LEARNING_APP_IOS_APP_IDS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    },
    webPort: parsed.PORTAL_WEB_PORT,
    publicCatalogOrg: undefined as string | undefined,
  };
}

const Cells = z.array(z.object({ id: z.string(), region: z.string(), apiUrl: z.string() }));

function parseCells(raw: string) {
  try {
    return Cells.parse(JSON.parse(raw));
  } catch {
    throw new Error('CELLS must be a JSON array of {"id","region","apiUrl"}');
  }
}
