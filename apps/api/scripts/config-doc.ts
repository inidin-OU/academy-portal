/** Generates docs/configuration.md from the API's settings schema and the helper programs' environments. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Writes docs/configuration.md: every setting of the API (the Env schema in src/config.ts) with
 * its default and its comment, by area. The test config-doc.test.ts keeps it current.
 */
const SECTIONS: Record<string, string> = {
  NODE_ENV: "Server, database and sessions",
  AUTH_MODE: "Sign-in and email",
  CORS_ORIGINS: "Web addresses and sign-up",
  STORAGE_DIR: "Files, media and live sessions",
  AI_PROVIDER: "AI: development fallback and limits",
  LAB_WORKERS: "Code lab",
  KMS_MASTER_KEY: "Encryption, cells and public addresses",
  BKT_FIT_HOURS: "Learning analytics and catalogue",
  STRIPE_SECRET_KEY: "Payments",
  HEYGEN_API_URL: "Provider addresses (change only for test doubles)",
  COMMONS_WORKERS: "Background workers and knowledge sources",
  LOG_LEVEL: "Logging",
};

interface Setting {
  name: string;
  kind: string;
  fallback: string;
  about: string;
}

/** Every setting in the Env schema of src/config.ts, in order, with its kind, default and comment. */
export function settings(source: string): Setting[] {
  const body = source.slice(
    source.indexOf("const Env = z.object({"),
    source.indexOf("\n});", source.indexOf("const Env = z.object({")),
  );
  const lines = body.split(/\r?\n/).slice(1);
  const out: Setting[] = [];
  let comment: string[] = [];
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (inBlock) {
      if (line.startsWith("*/")) inBlock = false;
      else comment.push(line.replace(/^\*\s?/, "").replace(/\s*\*\/$/, ""));
      if (line.endsWith("*/")) inBlock = false;
      continue;
    }
    if (line.startsWith("/**")) {
      // A comment that no setting follows (the next line is another comment) is dropped.
      const text = line.replace(/^\/\*\*\s?/, "");
      comment = [];
      if (text.endsWith("*/")) comment.push(text.replace(/\s*\*\/$/, ""));
      else {
        inBlock = true;
        if (text) comment.push(text);
      }
      continue;
    }
    if (line.startsWith("//")) {
      comment = [line.replace(/^\/\/\s?/, "")];
      continue;
    }
    const m = /^([A-Z][A-Z0-9_]+): (z\b.*|flag\(.*)$/.exec(line);
    if (!m) continue;
    out.push(settingAt(lines, i, m, comment));
    comment = [];
  }
  return out;
}

/** One setting from its line `m` (its schema may go on over the next lines) and the comment above it. */
function settingAt(lines: string[], i: number, m: RegExpExecArray, comment: string[]): Setting {
  // flag("x") is a "true"/"false" setting with that default (config.ts).
  let def = m[2]!.replace(/^flag\(("true"|"false")\),$/, 'z.enum(["true", "false"]).default($1),');
  // A setting's schema can span lines: up to the next setting or comment.
  for (let j = i + 1; j < lines.length && !/^\s*([A-Z][A-Z0-9_]+:|\/\*\*|\/\/)/.test(lines[j]!); j++)
    def += lines[j]!.trim();
  const values = /z\.enum\(\[([^\]]*)\]\)/.exec(def)?.[1]?.replace(/"/g, "").split(/,\s*/);
  const kind = values
    ? values.join() === "true,false"
      ? "true / false"
      : values.join(" / ")
    : def.includes("number()")
      ? "number"
      : def.includes(".url()")
        ? "URL"
        : "text";
  let fallback = /\.default\(([\s\S]*?)\)(?:,|\.transform|$)/.exec(def)?.[1]?.trim() ?? "";
  if (fallback === "DEV_JWT_SECRET") fallback = "a development value (refused in production)";
  else if (fallback) fallback = "`" + fallback.replace(/^"|"$/g, "").replace(/\|/g, "\\|") + "`";
  return {
    name: m[1]!,
    kind,
    fallback: fallback || "–",
    about: comment.join(" ").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim(),
  };
}

/**
 * The helper programs beside the API, each with an environment of its own. The test
 * (test/config-doc.test.ts) reads each program's file and holds this list to every name it reads.
 */
export const HELPERS: { name: string; file: string; about: string; settings: [string, string][] }[] = [
  {
    name: "Migrations",
    file: "src/db/migrate.ts",
    about: "Run by the API at its start and by `pnpm db:migrate`, with the API's settings.",
    settings: [
      [
        "MIGRATIONS_DIR",
        "Where the SQL migrations are; by default `migrations/` of the package, from the source or the bundle.",
      ],
    ],
  },
  {
    name: "Knowledge intake",
    file: "src/knowledge/intake.ts",
    about: "Part of the API: files waiting for the document reader (Docling).",
    settings: [
      [
        "ACADEMY_INTAKE_DIR",
        "The folder for those files; by default `academy-knowledge` in the system's temporary folder.",
      ],
    ],
  },
  {
    name: "Git gate",
    file: "src/git/gate-cli.ts",
    about: "academy-git-gate.service (ADR 0265), run as root; it reads none of the API's settings.",
    settings: [
      ["GIT_GATE_SOCKET", "Its socket (default /run/academy-git/gate.sock)."],
      [
        "GIT_GATE_USER",
        "The API's user: git runs as it in the container, and its group may connect (default academy-api).",
      ],
      ["GIT_CONTAINER", "The container git runs in (default academy-git)."],
      ["GIT_DOCKER", "The docker command (default docker)."],
    ],
  },
  {
    name: "Preview certificates",
    file: "src/labs/preview-certs-cli.ts",
    about:
      "academy-preview-certs.service (ADR 0186), run as root with `PREVIEW_CERTIFICATES=single`; settings in `/etc/academy/preview-certs.env`, written by `deploy/update.sh`.",
    settings: [
      ["PREVIEW_DOMAIN", "The previews' domain, as for the API."],
      ["PREVIEW_CERT_SOCKET", "Its socket (default /run/academy-preview/certs.sock)."],
      ["PREVIEW_CERT_GROUP", "The API's group, which may connect (default academy-api)."],
      ["PREVIEW_CERT_WEEKLY", "Certificates it asks for in a week at most, 1 to 45 (default 20)."],
      ["PREVIEW_CERTBOT", "The certbot command (default certbot)."],
      ["PREVIEW_WEBROOT", "The folder for the HTTP challenge (default /var/lib/academy-preview/webroot)."],
      ["PREVIEW_TLS_DIR", "Where the certificates go (default /var/lib/academy-preview/tls)."],
      ["PREVIEW_CERT_HOOK", "The hook run after a new certificate (required)."],
      ["PREVIEW_CERT_STATE", "Its record of what it asked for (default /var/lib/academy-preview/state.json)."],
      ["ACADEMY_CERT_EMAIL", "The address for the certificate authority's notices (optional)."],
    ],
  },
];

/** The names a helper's file reads from its environment. */
export function helperSettings(text: string): string[] {
  const found = new Set<string>();
  for (const re of [
    /process\.env\.([A-Z][A-Z0-9_]+)/g,
    // A call or a schema may span lines (Prettier breaks them): whitespace may stand between the parts.
    /process\.env\[\s*["']([A-Z][A-Z0-9_]+)["']\s*\]/g,
    /\benv\(\s*"([A-Z][A-Z0-9_]+)"/g,
    /^\s+([A-Z][A-Z0-9_]+): z(?=\s*\.)/gm,
  ]) {
    for (const m of text.matchAll(re)) found.add(m[1]!);
  }
  return [...found].sort();
}

/** The Markdown of docs/configuration.md: the settings by area, then the helper programs. */
export function configDoc(source: string): string {
  const all = settings(source);
  let out =
    "# Configuration\n\nGenerated from the settings schema in `apps/api/src/config.ts`; do not edit by hand. Regenerate with `corepack pnpm --filter @academy/api config:doc`.\n\n";
  out += `The API reads ${all.length} settings from its environment (in production \`/etc/Academy-api.env\`). Annotated examples: [apps/api/.env.example](../apps/api/.env.example) for development, [deploy/api.env.example](../deploy/api.env.example) for a server, [deploy/connectors.env.example](../deploy/connectors.env.example) for the connector host. "↑ as above" marks a setting described together with the one above it.\n\n`;
  out +=
    "In production the API refuses to start without `JWT_SECRET`, `IDENTITY_PEPPER` and `KMS_MASTER_KEY`, and with `AUTH_MODE=dev` or `LAB_ISOLATION=none`.\n\n" +
    "These are what belongs to one server or deployment. What the platform's team changes (mail, payment providers, AI, the sign-in apps, the organisations' defaults, the lab policy, the source agent, the operator's addresses, the RTC targets …) is set in the admin console and kept in the database; the portal reads it live (ADR 0478; the console's `docs/configuration.md` lists the settings that were environment variables here).\n";
  out +=
    "\n`COMPANY_TIME_ZONE` controls the operator's accounting dates and defaults to `UTC`. It is read by `apps/api/src/time/zones.ts`, separately from the settings schema. The installer asks for `PLATFORM_TIME_ZONE`, which controls operational schedules; it does not ask for the accounting zone. Set the same IANA `COMPANY_TIME_ZONE` explicitly in both API environments before issuing documents. For native services edit `/etc/Academy-api.env` and `/etc/academy/admin/admin.env`, then restart both APIs. For Docker edit the portal's `deploy/docker/api.env` and the console's `docker/admin.env`, then recreate both API containers.\n";
  for (const s of all) {
    // A comment above several settings describes them together: the ones after it point up.
    const first = Boolean(SECTIONS[s.name]);
    if (first) out += `\n## ${SECTIONS[s.name]}\n\n| Setting | Values | Default | What it does |\n|---|---|---|---|\n`;
    out += `| \`${s.name}\` | ${s.kind} | ${s.fallback} | ${s.about || (first ? "–" : "↑ as above")} |\n`;
  }
  out +=
    "\n## Web app\n\nThe web app (`apps/web`) needs no settings in production. `NEXT_PUBLIC_API_URL` names the API's address when it is not `api.<the web app's host>` (or port 4000 on the same host); `ALLOWED_DEV_ORIGINS` lets `next dev` serve other hostnames. See [apps/web/.env.example](../apps/web/.env.example).\n";
  out += "\n## Connector host\n\n| Setting | What it does |\n|---|---|\n";
  out +=
    "| `CONNECTOR_HOST_SECRET` | The same value as the API's `CONNECTOR_HOST_SECRET`; without it the connector host does not start. |\n";
  out += "| `PORTAL_URL` | Where the API is, from the connector host (default `http://127.0.0.1:4000`). |\n";
  out +=
    "| `CONNECTOR_HOST_REACH_PRIVATE` | Development only: `true` lets connectors reach private addresses (a local MinIO or Graph stand-in). |\n";
  out += "\n## Helper programs\n\nPrograms beside the API with settings of their own, outside the schema above.\n";
  for (const h of HELPERS) {
    out += `\n### ${h.name}\n\n${h.about} Source: \`apps/api/${h.file}\`.\n\n| Setting | What it does |\n|---|---|\n`;
    for (const [name, about] of h.settings) out += `| \`${name}\` | ${about} |\n`;
  }
  return out;
}

const config = fileURLToPath(new URL("../src/config.ts", import.meta.url));
/** Where the generated document lives in the repository. */
export const configDocPath = fileURLToPath(new URL("../../../docs/configuration.md", import.meta.url));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const doc = configDoc(readFileSync(config, "utf8"));
  writeFileSync(process.argv[2] ?? configDocPath, doc);
  console.log(settings(readFileSync(config, "utf8")).length);
}
