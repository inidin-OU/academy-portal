/**
 * The source a connection reads its people from, by its kind. Every source whose address the organisation chooses
 * is wrapped so the address is checked again before each call.
 */
import { withTenant } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { ProviderError } from "../../integrations/http.js";
import { checkWebhookUrl } from "../../webhooks/delivery.js";
import { Personio, PERSONIO_URL } from "../personio.js";
import { FrappeHr } from "../frappe.js";
import { Odoo } from "../odoo.js";
import { Horilla } from "../horilla.js";
import { OrangeHrm } from "../orangehrm.js";
import { CsvFile } from "../csv-file.js";
import { RestSource } from "../rest.js";
import { LocalConnector } from "../local-connector.js";
import { Factorial, FACTORIAL_URL } from "../factorial.js";
import { HiBob, HIBOB_URL } from "../hibob.js";
import { SuccessFactors } from "../successfactors.js";
import { Workday } from "../workday.js";
import type { HrSource } from "../source.js";
import { F_HR_CREDENTIALS, type ConnectionRow, type HrCredentials, type HrDeps } from "./types.js";

type SourceDeps = Pick<HrDeps, "config" | "source" | "sql" | "keyring" | "redis" | "connectors">;

/** A connection's source: the test's own, the local connector, a cloud system, a file, a REST API or an instance. */
export function sourceFor(deps: SourceDeps, c: ConnectionRow, creds: HrCredentials): HrSource {
  if (deps.source) return deps.source(c, creds);
  if (c.kind === "connector") {
    if (!deps.connectors) throw new HttpError(503, "connector_offline", "connectors are not available here");
    return new LocalConnector({ sql: deps.sql, redis: deps.redis, relay: deps.connectors }, c.tenantId, c.connectorId);
  }
  if (c.kind === "personio" || c.kind === "factorial" || c.kind === "hibob") return cloudSource(deps, c, creds);
  if (c.kind === "file") return fileSource(deps, c, creds);
  if (c.kind === "rest") return restSource(deps, c, creds);
  return selfHostedSource(deps, c, creds);
}

/** Runs the guard before each call of the source; `fields` is offered always, or only when the source has it. */
function guarded(source: HrSource, guard: () => Promise<unknown>, opts: { fieldsAlways: boolean }): HrSource {
  return {
    check: async () => {
      await guard();
      return source.check();
    },
    people: async () => {
      await guard();
      return source.people();
    },
    ...(opts.fieldsAlways || source.fields
      ? {
          fields: async () => {
            await guard();
            return source.fields!();
          },
        }
      : {}),
  };
}

function cloudSource(deps: SourceDeps, c: ConnectionRow, creds: HrCredentials): HrSource {
  // Cloud systems with one address; another only for test systems, never in production.
  const fixed = c.kind === "personio" ? PERSONIO_URL : c.kind === "factorial" ? FACTORIAL_URL : HIBOB_URL;
  const base = deps.config.env !== "production" && c.baseUrl ? c.baseUrl.replace(/\/$/, "") : fixed;
  return c.kind === "personio"
    ? new Personio(creds, base, c.fieldMappings)
    : c.kind === "factorial"
      ? new Factorial(creds, base, c.fieldMappings)
      : new HiBob(creds, base, c.fieldMappings);
}

function fileSource(deps: SourceDeps, c: ConnectionRow, creds: HrCredentials): HrSource {
  // A file (ADR 0061): its server, checked again before every fetch like a self-hosted system.
  const f = c.fileSettings!;
  const source = new CsvFile(f, creds, c.matchBy, c.fieldMappings, f.host ?? "");
  const guard = () =>
    checkWebhookUrl(f.transport === "https" ? f.url! : `https://${f.host}`, deps.config).catch(() => {
      throw new ProviderError("CSV file", 0, "the file's server is not reachable from the internet");
    });
  return guarded(source, guard, { fieldsAlways: true });
}

function restSource(deps: SourceDeps, c: ConnectionRow, creds: HrCredentials): HrSource {
  // Any JSON API (ADR 0062): its list and token addresses are checked before every call.
  const r = c.restSettings!;
  const check = (url: string) =>
    checkWebhookUrl(url, deps.config)
      .then(() => undefined)
      .catch(() => {
        throw new ProviderError("REST API", 0, "the API's address is not reachable from the internet");
      });
  const source = new RestSource(r, creds, c.fieldMappings, check);
  return guarded(source, () => check(r.url), { fieldsAlways: true });
}

function selfHostedSource(deps: SourceDeps, c: ConnectionRow, creds: HrCredentials): HrSource {
  // Self-hosted (ADR 0060): the instance's address, checked again before every use, so a name
  // that later points into the platform's own network is refused.
  const base = (c.baseUrl ?? "").replace(/\/$/, "");
  const source: HrSource =
    c.kind === "frappe"
      ? new FrappeHr(creds, base, c.fieldMappings)
      : c.kind === "odoo"
        ? new Odoo(creds, base, c.database ?? "", c.fieldMappings)
        : c.kind === "horilla"
          ? new Horilla(creds, base, c.fieldMappings)
          : // Workday's report and SuccessFactors' API server (ADR 0070), checked like an instance.
            c.kind === "workday"
            ? new Workday(creds, base, c.fieldMappings)
            : c.kind === "successfactors"
              ? new SuccessFactors(creds, base, c.database ?? "", c.fieldMappings)
              : new OrangeHrm(creds, base, c.fieldMappings, async (refreshToken) => {
                  // OrangeHRM replaces the refresh token on every use; the old one stops working.
                  await withTenant(deps.sql, { tenantId: c.tenantId }, async (tx) => {
                    const sealed = JSON.stringify(
                      await deps.keyring.sealJson(tx, c.tenantId, F_HR_CREDENTIALS, { ...creds, refreshToken }),
                    );
                    await tx`update hr_connections set credentials = ${sealed} where id = ${c.id}`;
                  });
                });
  const guard = () =>
    checkWebhookUrl(base, deps.config).catch(() => {
      throw new ProviderError(c.kind, 0, "the HR system's address is not reachable from the internet");
    });
  return guarded(source, guard, { fieldsAlways: false });
}
