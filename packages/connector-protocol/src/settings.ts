/** Validates connector configuration and coerces the supported setting values. */
import type { SettingField, SettingValue } from "./manifest";

export type SettingValues = Record<string, SettingValue>;

export interface SettingProblem {
  key: string;
  problem: "missing" | "type" | "option" | "unknown";
}

/**
 * Checks values against a manifest's fields and returns the clean values (defaults filled in).
 * `scope` says which fields this side sets: the portal's form sets "portal" fields (all of them for
 * a connector the portal runs itself); a connector reads "local" ones from where it runs, and "all"
 * checks the merged set before use.
 */
export function checkSettings(
  fields: SettingField[],
  values: Record<string, unknown>,
  scope: "portal" | "local" | "all",
): { values: SettingValues; problems: SettingProblem[] } {
  const out: SettingValues = {};
  const problems: SettingProblem[] = [];
  const own = fields.filter((f) => scope === "all" || f.scope === scope);
  for (const key of Object.keys(values)) {
    if (!own.some((f) => f.key === key)) problems.push({ key, problem: "unknown" });
  }
  for (const f of own) {
    const raw = values[f.key];
    const empty = raw === undefined || raw === null || raw === "" || (Array.isArray(raw) && raw.length === 0);
    if (empty) {
      if (f.default !== undefined) out[f.key] = f.default;
      else if (f.required) problems.push({ key: f.key, problem: "missing" });
      continue;
    }
    const value = coerce(f, raw);
    if (value === undefined) {
      problems.push({ key: f.key, problem: "type" });
      continue;
    }
    if (f.type === "select" && !f.options?.some((o) => o.value === value)) {
      problems.push({ key: f.key, problem: "option" });
      continue;
    }
    out[f.key] = value;
  }
  return { values: out, problems };
}

/** Parses and normalizes the HTTP address used by a connector setting. */
function settingUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString().replace(/\/$/, "") : undefined;
  } catch {
    return undefined;
  }
}

function coerce(f: SettingField, raw: unknown): SettingValue | undefined {
  switch (f.type) {
    case "number": {
      const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
      return Number.isFinite(n) ? n : undefined;
    }
    case "boolean":
      if (typeof raw === "boolean") return raw;
      if (raw === "true" || raw === "1") return true;
      if (raw === "false" || raw === "0") return false;
      return undefined;
    case "list":
      if (Array.isArray(raw) && raw.every((v) => typeof v === "string"))
        return raw.map((v) => v.trim()).filter(Boolean);
      if (typeof raw === "string")
        return raw
          .split(/[\n,]/)
          .map((v) => v.trim())
          .filter(Boolean);
      return undefined;
    case "url":
      return settingUrl(raw);
    default:
      return typeof raw === "string" ? (f.type === "secret" ? raw : raw.trim()) : undefined;
  }
}

/** The keys of secret fields, whose values are never shown again once set. */
export const secretKeys = (fields: SettingField[]) => fields.filter((f) => f.type === "secret").map((f) => f.key);
