/**
 * The knowledge bot in Teams (ADR 0090): the Teams app's bot is the organisation's own Entra app,
 * registered by it as an Azure Bot whose messaging endpoint is `/v1/teams/bot/messages`. Teams
 * posts each message there with a token from the Bot Framework; the academy answers through the
 * Bot Framework's connector with a token of the same Entra app. Only personal chats get answers.
 */

import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { createRemoteJWKSet, decodeJwt, jwtVerify } from "jose";
import { type Locale, isLocale } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Config } from "../config.js";
import { clientCredentialsToken } from "../auth/graph.js";
import { F_SECRET, directoryOf } from "../modules/sso/repo.js";
import { MICROSOFT_TOKEN_ALGORITHMS } from "../auth/jwt-algorithms.js";
import { answer, botHelp, botName, botWord, markdown, type BotPerson } from "../bot/ask.js";
import { debugIgnored, unreadBody } from "../logging/ignored.js";
export { defaultBotFramework, type BotFrameworkEndpoints } from "./bot-endpoints.js";

const BOT_SCOPE = "https://api.botframework.com/.default";

/** What the Teams bot needs: the database, keys, the configuration and a log. */
export interface BotDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  log: FastifyBaseLogger;
}

/** A Bot Framework activity, the fields the bot reads. */
export interface Activity {
  type?: string;
  id?: string;
  text?: string;
  serviceUrl?: string;
  locale?: string;
  from?: { id?: string; aadObjectId?: string; name?: string };
  recipient?: { id?: string };
  conversation?: { id?: string; conversationType?: string; tenantId?: string };
  channelData?: { tenant?: { id?: string } };
  membersAdded?: { id?: string }[];
}

interface BotApp {
  tenantId: string;
  clientId: string;
  issuer: string;
  clientSecret: string;
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const keysOf = (url: string) => {
  let keys = keySets.get(url);
  if (!keys) keySets.set(url, (keys = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000 })));
  return keys;
};

/** The organisation whose bot the token is for, by the Entra app it names, once the token checks out. */
export async function verifyActivityToken(
  sql: Sql,
  config: Config,
  header: string | undefined,
  serviceUrl: string | undefined,
): Promise<BotApp | null> {
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;
  let aud: string | undefined;
  try {
    const a = decodeJwt(token).aud;
    aud = Array.isArray(a) ? a[0] : a;
  } catch {
    return null;
  }
  if (!aud) return null;
  // Looked up before the tenant is known: the Entra app belongs to one organisation.
  const [app] = await sql<BotApp[]>`
    select a.tenant_id, c.client_id, c.issuer, c.client_secret from teams_apps a join sso_connections c on c.id = a.connection_id
    where c.client_id = ${aud} and c.provider = 'microsoft' and c.active and a.bot`;
  if (!app) return null;
  const bf = config.msBot;
  const directory = directoryOf(app.issuer);
  try {
    const decoded = decodeJwt(token);
    if (decoded.iss === bf.issuer) {
      const { payload } = await jwtVerify(token, keysOf(bf.keysUrl), {
        issuer: bf.issuer,
        audience: app.clientId,
        algorithms: MICROSOFT_TOKEN_ALGORITHMS,
        clockTolerance: 300,
      });
      // The Bot Framework names the connector the activity came from; it must be the one we answer.
      if (
        payload.serviceurl &&
        serviceUrl &&
        String(payload.serviceurl).replace(/\/$/, "") !== serviceUrl.replace(/\/$/, "")
      )
        return null;
    } else {
      // Single-tenant bots may also get tokens of the organisation's own directory.
      if (!directory) return null;
      const login = config.msGraph.loginUrl.replace(/\/$/, "");
      await jwtVerify(token, keysOf(`${login}/${directory}/discovery/v2.0/keys`), {
        issuer: [
          `${login}/${directory}/v2.0`,
          `https://login.microsoftonline.com/${directory}/v2.0`,
          `https://sts.windows.net/${directory}/`,
        ],
        audience: app.clientId,
        algorithms: MICROSOFT_TOKEN_ALGORITHMS,
        clockTolerance: 300,
      });
    }
  } catch {
    return null;
  }
  return app;
}

/** The connector address, only on Microsoft's hosts (or the stand-in a test names). */
export function trustedServiceUrl(config: Config, url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const ok = config.msBot.serviceHosts.some((h) =>
      h.startsWith(".") ? u.hostname.endsWith(h) : u.hostname === h || u.host === h,
    );
    if (!ok || (u.protocol !== "https:" && !config.msBot.serviceHosts.includes(u.host))) return null;
    return url.endsWith("/") ? url : `${url}/`;
  } catch {
    return null;
  }
}

const tokens = new Map<string, { value: string; expiresAt: number }>();
async function connectorToken(deps: BotDeps, app: BotApp): Promise<string> {
  const key = `${app.tenantId}:${app.clientId}`;
  let t = tokens.get(key);
  if (!t || t.expiresAt < Date.now() + 60_000) {
    const secret = await withTenant(deps.sql, { tenantId: app.tenantId }, (tx) =>
      deps.keyring.decrypt(tx, app.tenantId, F_SECRET, app.clientSecret),
    );
    tokens.set(
      key,
      (t = await clientCredentialsToken(deps.config.msGraph, {
        tenantId: directoryOf(app.issuer)!,
        clientId: app.clientId,
        clientSecret: secret,
        scope: BOT_SCOPE,
      })),
    );
  }
  return t.value;
}

/**
 * Who wrote: the person the Teams app already knows by their Entra object id, or the member of the
 * organisation whose address the Bot Framework gives for them (in a proven domain of the sign-in).
 */
async function personOf(
  deps: BotDeps,
  app: BotApp,
  a: Activity,
  service: string,
  token: string,
): Promise<BotPerson | null> {
  const oid = a.from?.aadObjectId;
  if (!oid) return null;
  const known = await withTenant(
    deps.sql,
    { tenantId: app.tenantId },
    (tx) => tx<{ userId: string; locale: Locale | null }[]>`
    select m.user_id, u.locale from teams_members m join users u on u.id = m.user_id
    where m.tenant_id = ${app.tenantId} and m.aad_object_id = ${oid} and u.erased_at is null and u.suspended_at is null`,
  );
  if (known[0]) return { tenantId: app.tenantId, userId: known[0].userId, locale: known[0].locale };
  const res = await fetch(
    `${service}v3/conversations/${encodeURIComponent(a.conversation!.id!)}/members/${encodeURIComponent(a.from!.id!)}`,
    {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!res.ok) return null;
  const m = (await res.json().catch(unreadBody("msteams.bot", {}))) as {
    email?: string;
    userPrincipalName?: string;
    aadObjectId?: string;
  };
  if (m.aadObjectId && m.aadObjectId !== oid) return null;
  const addresses = [m.email, m.userPrincipalName]
    .filter((x): x is string => !!x && x.includes("@"))
    .map((x) => x.toLowerCase());
  if (!addresses.length) return null;
  return withTenant(deps.sql, { tenantId: app.tenantId }, async (tx) => {
    const [u] = await tx<{ id: string; locale: Locale | null }[]>`
      select u.id, u.locale from users u
      where u.tenant_id = ${app.tenantId} and u.email = any(${addresses}) and not u.external and u.erased_at is null and u.suspended_at is null
        and exists (select 1 from sso_domains d join sso_connections c on c.id = d.connection_id
          where c.client_id = ${app.clientId} and d.verified_at is not null and d.domain = split_part(u.email, '@', 2))
      limit 1`;
    if (!u) return null;
    await tx`insert into teams_members (tenant_id, user_id, aad_object_id) values (${app.tenantId}, ${u.id}, ${oid})
      on conflict (tenant_id, user_id) do update set aad_object_id = excluded.aad_object_id, seen_at = now()`;
    return { tenantId: app.tenantId, userId: u.id, locale: u.locale };
  });
}

const localeOf = (tag: string | undefined): Locale | null => {
  const l = tag?.slice(0, 2).toLowerCase();
  return isLocale(l) ? l : null;
};

/** Whether the chat is in another directory than the organisation's own (it must be in its own). */
function outsideDirectory(app: BotApp, a: Activity): boolean {
  const directory = directoryOf(app.issuer);
  const tenant = a.conversation?.tenantId ?? a.channelData?.tenant?.id;
  return !!(tenant && directory && tenant !== directory);
}

/** Whether the bot was just installed in someone's personal scope. */
const addedInPersonalScope = (a: Activity): boolean =>
  !!(a.conversation?.conversationType === "personal" && a.membersAdded?.some((m) => m.id === a.recipient?.id));

/** Handles one activity after Teams has had its answer: typing, then the reply in the same chat. */
export async function handleActivity(server: FastifyInstance, deps: BotDeps, app: BotApp, a: Activity): Promise<void> {
  const service = trustedServiceUrl(deps.config, a.serviceUrl);
  const conversation = a.conversation?.id;
  if (!service || !conversation) return;
  if (outsideDirectory(app, a)) return;
  const token = await connectorToken(deps, app);
  const post = (activity: Record<string, unknown>) =>
    fetch(`${service}v3/conversations/${encodeURIComponent(conversation)}/activities`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(activity),
      signal: AbortSignal.timeout(15_000),
    });
  const reply = (text: string) =>
    post({ type: "message", textFormat: "markdown", text, ...(a.id ? { replyToId: a.id } : {}) });
  const fallback = localeOf(a.locale);

  if (a.type === "conversationUpdate") {
    // Installed in someone's personal scope: say what the bot does.
    if (addedInPersonalScope(a)) await reply(botHelp(fallback, await botName(deps.sql, { tenantId: app.tenantId })));
    return;
  }
  if (a.type !== "message") return;
  if (a.conversation?.conversationType && a.conversation.conversationType !== "personal") {
    await reply(botWord(fallback, "personalOnly"));
    return;
  }
  const person = await personOf(deps, app, a, service, token);
  if (!person) {
    await reply(botWord(fallback, "unknown"));
    return;
  }
  await post({ type: "typing" }).catch(debugIgnored("msteams.typing", "the typing sign is only a courtesy"));
  const text = (a.text ?? "").replace(/<at>[^<]*<\/at>/g, "").trim();
  const result = await answer({ app: server, sql: deps.sql, cellId: deps.config.cell.id }, person, "teams", text);
  const res = await reply(markdown(result, person.locale));
  if (!res.ok) deps.log.warn({ status: res.status }, "teams bot reply refused");
}
