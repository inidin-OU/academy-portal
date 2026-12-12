// An organisation's Microsoft Teams connection: who a Teams token names (RS256 only, jwt-algorithms.ts), the links
// to the portal's tabs, and the activities sent to Teams.
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Config } from "../config.js";
import { ownApiUrls } from "../config-host-move.js";
import { companyIdentity, SsoError, type CompanyIdentity } from "../auth/sso.js";
import { clientCredentialsToken } from "../auth/graph.js";
import { F_SECRET, directoryOf, type ConnectionRow } from "../modules/sso/repo.js";
import { productName } from "../operator/operator.js";
import type { PersonMessage } from "../slack/service.js";
import { MICROSOFT_TOKEN_ALGORITHMS } from "../auth/jwt-algorithms.js";

/** The scope the Entra app exposes for the Teams tab (ADR 0072). */
export const TEAMS_SCOPE = "access_as_user";
/** The tab is served by the API, so the Application ID URI names the API's host. */
export const applicationIdUri = (apiUrl: string, clientId: string) => `api://${new URL(apiUrl).host}/${clientId}`;
/** Teams' own clients, pre-authorised for the scope (desktop and mobile; web). */
export const TEAMS_CLIENTS = ["1fec8e78-bce4-4aaf-ab1b-5451cc387264", "5e3ce6c0-2b1f-4285-8d4b-75ee78787346"];

export interface TeamsDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const keysOf = (url: string) => {
  let keys = keySets.get(url);
  if (!keys) keySets.set(url, (keys = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000 })));
  return keys;
};

/**
 * The person in the token Teams gives the tab: signed by Microsoft for the connection's directory,
 * for the organisation's Entra app (its client id or Application ID URI), with the tab's scope.
 * Teams issues v1 or v2 tokens depending on the app registration; both are accepted.
 */
export async function teamsIdentity(config: Config, c: ConnectionRow, token: string): Promise<CompanyIdentity> {
  const tid = directoryOf(c.issuer);
  if (c.provider !== "microsoft" || !tid) throw new SsoError("sso_wrong_directory");
  const login = config.msGraph.loginUrl.replace(/\/$/, "");
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keysOf(`${login}/${tid}/discovery/v2.0/keys`), {
      issuer: [c.issuer, `https://sts.windows.net/${tid}/`],
      // After a move to new host names the Entra app keeps the old Application ID URI until the organisation changes it.
      audience: [c.clientId, ...ownApiUrls(config, "").map((u) => applicationIdUri(u, c.clientId))],
      algorithms: MICROSOFT_TOKEN_ALGORITHMS,
    }));
  } catch {
    throw new SsoError("sso_failed");
  }
  if (
    !String(payload.scp ?? "")
      .split(" ")
      .includes(TEAMS_SCOPE)
  )
    throw new SsoError("sso_failed");
  // v1 tokens name the address `upn` (or `unique_name`) instead of `preferred_username`.
  const email = [payload.email, payload.preferred_username, payload.upn, payload.unique_name].find(
    (v) => typeof v === "string" && v.includes("@"),
  );
  return companyIdentity("microsoft", { ...payload, ...(email ? { preferred_username: email } : {}) }, tid);
}

/** A deep link into the app's tab, labelled with the operator's product name; `path` (in the academy) opens there. */
export function tabLink(appId: string, entity: "trainings" | "team", label: string, path?: string): string {
  const q = new URLSearchParams({ label });
  if (path) q.set("context", JSON.stringify({ subEntityId: path }));
  return `https://teams.microsoft.com/l/entity/${appId}/${entity}?${q}`;
}

interface Target {
  appId: string;
  activity: boolean;
  clientId: string;
  clientSecret: string;
  issuer: string;
  oid: string | null;
}
async function target(tx: Tx, tenantId: string, userId: string): Promise<Target | null> {
  const [t] = await tx<Target[]>`select a.app_id, a.activity, c.client_id, c.client_secret, c.issuer,
      (select m.aad_object_id from teams_members m where m.tenant_id = ${tenantId} and m.user_id = ${userId}) as oid
    from teams_apps a join sso_connections c on c.id = a.connection_id where a.tenant_id = ${tenantId} and c.active`;
  return t ?? null;
}
const graphTokens = new Map<string, { value: string; expiresAt: number }>();

/**
 * A notice in the person's Teams activity feed (Graph `sendActivityNotification`, application
 * permission TeamsActivity.Send). False when Teams cannot be used for them: no app, no permission,
 * not opened yet, or not installed for them; the caller then mails.
 */
export async function sendTeamsActivity(
  deps: TeamsDeps,
  tenantId: string,
  userId: string,
  msg: PersonMessage,
): Promise<boolean> {
  const t = await withTenant(deps.sql, { tenantId }, async (tx) => {
    const found = await target(tx, tenantId, userId);
    if (!found?.activity || !found.oid) return null;
    return { ...found, secret: await deps.keyring.decrypt(tx, tenantId, F_SECRET, found.clientSecret) };
  });
  if (!t) return false;
  const tid = directoryOf(t.issuer)!;
  const key = `${tenantId}:${t.clientId}`;
  let token = graphTokens.get(key);
  if (!token || token.expiresAt < Date.now() + 60_000)
    graphTokens.set(
      key,
      (token = await clientCredentialsToken(deps.config.msGraph, {
        tenantId: tid,
        clientId: t.clientId,
        clientSecret: t.secret,
      })),
    );
  const path = msg.link ? new URL(msg.link.url).pathname : undefined;
  const label = await productName(deps.sql);
  const res = await fetch(
    `${deps.config.msGraph.graphUrl.replace(/\/$/, "")}/v1.0/users/${encodeURIComponent(t.oid!)}/teamwork/sendActivityNotification`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token.value}`, "content-type": "application/json" },
      body: JSON.stringify({
        topic: {
          source: "text",
          value: msg.title.slice(0, 120),
          webUrl: tabLink(t.appId, "trainings", label, path),
        },
        activityType: "academyNotice",
        previewText: { content: msg.text.slice(0, 150) },
        templateParameters: [{ name: "title", value: msg.title.slice(0, 120) }],
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (res.ok) return true;
  // Not installed for the person, or the permission is missing: email instead.
  if (res.status === 403 || res.status === 404 || res.status === 400) return false;
  throw new Error(`Microsoft Graph answered ${res.status}`);
}

/** Teams counts as set up for delivery once the app may write to the activity feed. */
export async function teamsDeliveryReady(tx: Tx, tenantId: string): Promise<boolean> {
  const [r] =
    await tx`select 1 from teams_apps a join sso_connections c on c.id = a.connection_id where a.tenant_id = ${tenantId} and a.activity and c.active`;
  return !!r;
}
