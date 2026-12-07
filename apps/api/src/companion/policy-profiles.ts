import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { policyForSubject, subjectOf } from "../policy/learner.js";
import { TOOLS } from "../modules/mcp/tools.js";
import { scopeOfTool } from "../modules/mcp/scopes.js";
import { companyDay } from "../time/company.js";
import { signCompanionDocument } from "./models.js";

export const POLICY_PROFILE_JWS_TYPE = "policy-profile+jws";
export const TOOL_FACTS_JWS_TYPE = "tool-facts+jws";
/** A signed document is valid this long: an old one cannot be replayed later. */
const VALID_MS = 24 * 3600 * 1000;

export type Audience = "adult" | "org-adult" | "org-minor" | "school";

/** The person's audience: minors through their organisation (a school's own), adults in an organisation, everyone else adult. */
export async function audienceOf(sql: Sql, user: Parameters<typeof subjectOf>[1]): Promise<Audience> {
  const subject = await subjectOf(sql, user);
  const policy = await policyForSubject(sql, subject);
  if (policy.minor) return subject?.scope === "school" ? "school" : "org-minor";
  return !subject || subject.scope === "platform" ? "adult" : "org-adult";
}

/** What the app learns about the tools from the portal itself (no judgement): scope, method, money, reading only. */
export function toolFacts() {
  const tools = [...TOOLS.values()]
    .filter((t) => !t.local)
    .map((t) => {
      const scope = scopeOfTool(t);
      return { tool: t.name, scope, method: t.method, costsMoney: scope === "purchase", readsOnly: t.method === "GET" };
    })
    .sort((a, b) => (a.tool < b.tool ? -1 : 1));
  const version = createHash("sha256").update(JSON.stringify(tools)).digest("hex").slice(0, 16);
  return { version, tools };
}

/**
 * The learning app's policy profile and tool facts (ADR 0384), signed like the model catalog
 * (ADR 0378). A profile is the same for everyone in an audience and holds nothing about the person.
 */
export async function companionPolicyRoutes(
  app: FastifyInstance,
  { sql, kms, apiUrl }: { sql: Sql; kms: PlatformKms; apiUrl: string },
) {
  app.get("/v1/companion/policy-profile", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    reply.header("cache-control", "private, no-store");
    const audience = await audienceOf(sql, req.user);
    const [row] = await sql<
      {
        profileId: string;
        version: number;
        document: Record<string, unknown>;
        legalBasisRef: string;
        validFrom: Date;
      }[]
    >`
      select profile_id, version, document, legal_basis_ref, valid_from from companion_policy_profiles
      where audience = ${audience} and published_at is not null and valid_from <= ${companyDay()}::date
    `;
    // zone: company – the platform publishes the profile: it takes effect on its day in the company's zone
    // None published: the app keeps its strictest built-in profile.
    if (!row) return { audience, profile: null };
    const now = new Date();
    const payload = {
      ...row.document,
      profileId: row.profileId,
      version: row.version,
      audience,
      legalBasisRef: row.legalBasisRef,
      // zone: utc – a date column arrives as midnight UTC of that day: this gives the day back
      validFrom: row.validFrom.toISOString().slice(0, 10),
      origin: apiUrl,
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + VALID_MS).toISOString(),
    };
    return { audience, profile: await signCompanionDocument(sql, kms, POLICY_PROFILE_JWS_TYPE, payload) };
  });

  app.get("/v1/companion/tool-facts", { preHandler: [app.authenticateAccount] }, async (_req, reply) => {
    reply.header("cache-control", "private, no-store");
    const now = new Date();
    const facts = toolFacts();
    return {
      facts: await signCompanionDocument(sql, kms, TOOL_FACTS_JWS_TYPE, {
        ...facts,
        origin: apiUrl,
        issuedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + VALID_MS).toISOString(),
      }),
    };
  });
}
