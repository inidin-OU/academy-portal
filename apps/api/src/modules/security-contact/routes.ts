// The security contact: /.well-known/security.txt with the operator's address for reports.
import type { FastifyInstance } from "fastify";
import type { Sql } from "../../db/client.js";
import { operatorSettings } from "../../operator/operator.js";
import { warnIgnored } from "../../logging/ignored.js";

/**
 * Where to report a vulnerability (ADR 0322): the installation's security contact as
 * `security.txt` (RFC 9116). The web app serves it at `/.well-known/security.txt`, where people
 * and scanners look. The contact is the operator's security contact from the admin console, else
 * the operator's own address (ADR 0269); an
 * installation with neither has no such file.
 */

/** A report goes to an address somebody reads for half a year at least; the date moves with every month. */
function expires(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 7, 1));
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** The file's text; `contact` is an email address or an https address of a form. */
export function securityTxt(contact: string, webUrl: string, now = new Date()): string {
  const to = /^https:\/\//i.test(contact) ? contact : `mailto:${contact}`;
  return [
    `Contact: ${to}`,
    `Expires: ${expires(now)}`,
    "Preferred-Languages: en, de",
    `Canonical: ${webUrl.replace(/\/+$/, "")}/.well-known/security.txt`,
    "",
  ].join("\n");
}

/** Registers security.txt: the configured contact, else the operator's address from the settings. */
export async function securityContactRoutes(
  app: FastifyInstance,
  { sql, contact: set, webUrl }: { sql: Sql; contact: () => string | null; webUrl: string },
) {
  app.get("/v1/security.txt", async (_req, reply) => {
    const contact =
      set() ??
      (
        await operatorSettings(sql).catch(
          warnIgnored(
            "operator.settings",
            "the operator's settings couldn't be read: the configured contact holds",
            null,
          ),
        )
      )?.email ??
      null;
    if (!contact) return reply.status(404).send({ error: "not_found", message: "no security contact is set" });
    return reply
      .header("content-type", "text/plain; charset=utf-8")
      .header("cache-control", "public, max-age=86400")
      .send(securityTxt(contact, webUrl));
  });
}
