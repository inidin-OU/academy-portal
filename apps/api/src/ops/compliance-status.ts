import { aiSystemCards } from "@academy/contracts";
import { loadConfig } from "../config.js";
import { DPA_VERSION } from "../legal/dpa.js";
import { TERMS_VERSION } from "../legal/terms.js";

/** An allowlisted readback. Never return the rest of a process's environment or invalid input. */
export function complianceStatus(environment: string) {
  const values = environment.split("\0").filter((v) => v.startsWith("ORG_DELETE_AFTER_EXPORT_DAYS="));
  if (values.length > 1) throw new Error("ambiguous erasure setting");
  const raw = values[0]?.slice("ORG_DELETE_AFTER_EXPORT_DAYS=".length);
  let erasureDays: number;
  try {
    // Use the actual configuration parser/default, with no other process values admitted.
    erasureDays = loadConfig({
      NODE_ENV: "test",
      ...(raw === undefined ? {} : { ORG_DELETE_AFTER_EXPORT_DAYS: raw }),
    }).orgDeleteAfterExportDays;
  } catch {
    throw new Error("invalid erasure setting");
  }
  const card = aiSystemCards.find((c) => c.key === "live_tutor")!;
  return {
    dpaVersion: DPA_VERSION,
    termsVersion: TERMS_VERSION,
    liveTutor: { serves: card.serves, purposes: card.purposes, services: card.services, data: card.data },
    orgDeleteAfterExportDays: erasureDays,
    erasureSettingSource: raw === undefined ? "application_default" : "api_process_environment",
  };
}
