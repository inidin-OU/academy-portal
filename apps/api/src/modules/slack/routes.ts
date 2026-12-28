/** The platform's Slack app: an organisation's installation, each person's channel, and Slack's events. */
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  SaveDeliveryDefaultRequest,
  SaveMyDeliveryRequest,
  type DeliveryChannel,
  type MyDeliveryView,
  type SlackInstallView,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { productName } from "../../operator/operator.js";
import { availableChannels, deliveryChannel } from "../../notify/deliver.js";
import { SLACK_SCOPES, slackCall, verifySlackSignature } from "../../slack/api.js";
import {
  answerDirectMessage,
  F_SLACK_TOKEN,
  forgetInstallation,
  installation,
  platformSlack,
  publishHome,
  sendSlackMessage,
  type SlackDeps,
} from "../../slack/service.js";
import { warnIgnored } from "../../logging/ignored.js";

type Deps = SlackDeps & { redis: Redis };
const paths = (apiUrl: string) => ({
  events: `${apiUrl.replace(/\/$/, "")}/v1/slack/events`,
  redirect: `${apiUrl.replace(/\/$/, "")}/v1/slack/oauth/callback`,
});

/**
 * The platform's Slack app (ADR 0065): platform administrators keep its credentials, each
 * organisation installs it into its workspace, people get direct messages and a Home tab, and
 * each person chooses how they are told.
 */
export async function slackRoutes(app: FastifyInstance, deps: Deps) {
  const { sql, kms, config } = deps;
  const urls = paths(config.cell.apiUrl);
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const signedIn = { preHandler: [app.authenticate] };

  // ── An organisation's installation ──
  const installView = async (tenantId: string): Promise<SlackInstallView> => {
    const available = !!(await platformSlack(sql, kms));
    return withTenant(sql, { tenantId }, async (tx) => {
      const [i] = await tx<
        { teamName: string; installedAt: Date }[]
      >`select team_name, installed_at from slack_installations where tenant_id = ${tenantId}`;
      const [d] = await tx<
        { defaultChannel: DeliveryChannel }[]
      >`select default_channel from delivery_settings where tenant_id = ${tenantId}`;
      return {
        available,
        installed: i ? { teamName: i.teamName, installedAt: i.installedAt.toISOString() } : null,
        defaultChannel: d?.defaultChannel ?? "email",
      };
    });
  };
  const ctx: SlackCtx = { deps, urls, admins, signedIn, installView };
  registerSlackInstall(app, ctx);
  registerSlackAdmin(app, ctx);
  registerMyDelivery(app, ctx);
}

/** What the Slack routes share, built once per registration: the app's addresses, the guards, the view. */
interface SlackCtx {
  deps: Deps;
  urls: ReturnType<typeof paths>;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  signedIn: { preHandler: FastifyInstance["authenticate"][] };
  installView: (tenantId: string) => Promise<SlackInstallView>;
}

/** The organisation's installation: its state, the way to Slack, and Slack's way back. */
function registerSlackInstall(app: FastifyInstance, ctx: SlackCtx) {
  const { deps, urls, admins, installView } = ctx;
  const { sql, keyring, kms, config, redis } = deps;
  app.get("/v1/admin/slack", admins, async (req) => ({ slack: await installView(req.user.tid) }));

  app.post("/v1/admin/slack/install", admins, async (req) => {
    const p = await platformSlack(sql, kms);
    if (!p) throw new HttpError(409, "slack_unavailable", "The platform has no Slack app yet.");
    const state = randomBytes(24).toString("base64url");
    await redis.set(
      `slack-oauth:${state}`,
      JSON.stringify({ tenantId: req.user.tid, userId: req.user.sub }),
      "EX",
      600,
    );
    const q = new URLSearchParams({
      client_id: p.clientId,
      scope: SLACK_SCOPES.join(","),
      redirect_uri: urls.redirect,
      state,
    });
    return { url: `${config.slack.authorizeUrl}?${q}` };
  });

  /** Slack sends the administrator back here; the bot token is sealed with the organisation's key. */
  app.get("/v1/slack/oauth/callback", async (req, reply) => {
    const back = (result: string) => reply.redirect(`${config.webUrl}/admin/integrations?slack=${result}#chat/slack`);
    const q = z
      .object({
        code: z.string().max(500).optional(),
        state: z.string().max(200),
        error: z.string().max(200).optional(),
      })
      .safeParse(req.query);
    if (!q.success) return back("failed");
    const saved = await redis.getdel(`slack-oauth:${q.data.state}`);
    if (!saved || !q.data.code || q.data.error) return back(q.data.error === "access_denied" ? "cancelled" : "failed");
    const s = JSON.parse(saved) as { tenantId: string; userId: string };
    const p = await platformSlack(sql, kms);
    if (!p) return back("failed");
    try {
      const r = await slackCall<{
        access_token?: string;
        bot_user_id?: string;
        scope?: string;
        team?: { id?: string; name?: string };
        token_type?: string;
      }>(
        config.slack,
        "oauth.v2.access",
        null,
        { client_id: p.clientId, client_secret: p.clientSecret, code: q.data.code, redirect_uri: urls.redirect },
        true,
      );
      const teamId = r.team?.id,
        token = r.access_token,
        botUserId = r.bot_user_id;
      if (!token || !teamId || !botUserId || r.token_type !== "bot") return back("failed");
      const teamName = r.team?.name ?? teamId;
      await withTenant(sql, { tenantId: s.tenantId }, async (tx) => {
        const [admin] =
          await tx`select 1 from users where id = ${s.userId} and not external and erased_at is null and suspended_at is null and roles_can(roles, 'manageOrg')`;
        if (!admin) throw forbidden();
        const sealed = await keyring.sealJson(tx, s.tenantId, F_SLACK_TOKEN, { token });
        await tx`insert into slack_installations (tenant_id, team_id, team_name, bot_user_id, bot_token, scopes, installed_by)
          values (${s.tenantId}, ${teamId}, ${teamName}, ${botUserId}, ${tx.json(sealed)}, ${r.scope ?? ""}, ${s.userId})
          on conflict (tenant_id) do update set team_id = excluded.team_id, team_name = excluded.team_name, bot_user_id = excluded.bot_user_id,
            bot_token = excluded.bot_token, scopes = excluded.scopes, installed_by = excluded.installed_by, installed_at = now()`;
        await tx`delete from slack_members where tenant_id = ${s.tenantId}`;
        await audit(tx, {
          tenantId: s.tenantId,
          actorId: s.userId,
          action: "slack.installed",
          details: { team: teamId },
        });
      });
      return back("installed");
    } catch {
      // Also: the workspace is already installed for another organisation (team_id is unique).
      return back("failed");
    }
  });
}

/** Disconnecting, the organisation's default channel, and a test message. */
function registerSlackAdmin(app: FastifyInstance, ctx: SlackCtx) {
  const { deps, admins, installView } = ctx;
  const { sql, keyring, config } = deps;
  /** Disconnects here and revokes the token at Slack. */
  app.delete("/v1/admin/slack", admins, async (req) => {
    const token = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const i = await installation(tx, keyring, req.user.tid);
      if (!i) throw notFound("Slack installation");
      await forgetInstallation(tx, req.user.tid);
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "slack.removed" });
      return i.token;
    });
    await slackCall(config.slack, "auth.revoke", token, {}, true).catch(
      warnIgnored(
        "slack.revoke",
        "the token couldn't be revoked at Slack: it is deleted here, Slack ends it when the app is removed",
      ),
    );
    return { ok: true };
  });

  app.put("/v1/admin/slack/delivery", admins, async (req) => {
    const body = parseBody(SaveDeliveryDefaultRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`insert into delivery_settings (tenant_id, default_channel) values (${req.user.tid}, ${body.defaultChannel})
        on conflict (tenant_id) do update set default_channel = excluded.default_channel`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "delivery.default_changed",
        details: { channel: body.defaultChannel },
      });
    });
    return { slack: await installView(req.user.tid) };
  });

  /** A message to the administrator themselves, to see that it arrives. */
  app.post("/v1/admin/slack/test", admins, async (req) => {
    try {
      const sent = await sendSlackMessage(deps, req.user.tid, req.user.sub, {
        title: await productName(sql),
        text: "✓",
        link: { url: config.webUrl, label: await productName(sql) },
      });
      if (!sent)
        throw new HttpError(
          409,
          "slack_member_unknown",
          "No member of the Slack workspace has your email address, or Slack is not installed.",
        );
      return { ok: true };
    } catch (err) {
      throw providerFailure(err);
    }
  });
}

/** How each person is told: their own choice, else the organisation's. */
function registerMyDelivery(app: FastifyInstance, ctx: SlackCtx) {
  const { deps, signedIn } = ctx;
  const { sql } = deps;
  // ── Each person's choice ──
  const myView = async (tenantId: string, userId: string): Promise<MyDeliveryView> =>
    withTenant(sql, { tenantId }, async (tx) => {
      const [own] = await tx<
        { channel: DeliveryChannel }[]
      >`select channel from delivery_preferences where tenant_id = ${tenantId} and user_id = ${userId}`;
      return {
        own: own?.channel ?? null,
        effective: await deliveryChannel(tx, tenantId, userId),
        available: await availableChannels(tx, tenantId),
      };
    });
  app.get("/v1/me/delivery", signedIn, async (req) => ({ delivery: await myView(req.user.tid, req.user.sub) }));
  app.put("/v1/me/delivery", signedIn, async (req) => {
    const body = parseBody(SaveMyDeliveryRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (body.channel === null)
        await tx`delete from delivery_preferences where tenant_id = ${req.user.tid} and user_id = ${req.user.sub}`;
      else
        await tx`insert into delivery_preferences (tenant_id, user_id, channel) values (${req.user.tid}, ${req.user.sub}, ${body.channel})
        on conflict (tenant_id, user_id) do update set channel = excluded.channel`;
    });
    return { delivery: await myView(req.user.tid, req.user.sub) };
  });
}

/** Slack's events, signed with the app's signing secret; raw bytes kept for the signature. */
export async function slackEventRoutes(app: FastifyInstance, deps: Deps) {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: 256 * 1024 }, (_req, body, done) =>
    done(null, body),
  );
  app.post("/v1/slack/events", async (req, reply) => {
    const raw = req.body as Buffer;
    const p = await platformSlack(deps.sql, deps.kms);
    const header = (n: string) => (typeof req.headers[n] === "string" ? (req.headers[n] as string) : undefined);
    if (
      !p ||
      !Buffer.isBuffer(raw) ||
      !verifySlackSignature(raw, header("x-slack-request-timestamp"), header("x-slack-signature"), p.signingSecret)
    ) {
      throw new HttpError(401, "invalid_webhook", "Invalid Slack signature.");
    }
    const body = JSON.parse(raw.toString("utf8")) as {
      type?: string;
      challenge?: string;
      team_id?: string;
      event?: SlackEvent;
    };
    if (body.type === "url_verification") return { challenge: body.challenge };
    if (body.type !== "event_callback" || !body.team_id) return reply.code(200).send();
    const event = body.event ?? {};
    // Slack wants an answer within three seconds: the work runs after it.
    if (event.type === "app_home_opened" && event.tab === "home" && event.user) {
      void publishHome(deps, body.team_id, event.user).catch((err) =>
        req.log.warn({ err }, "slack home not published"),
      );
    }
    // A direct message to the app: the knowledge bot answers (ADR 0090). Slack's retries of a slow ack are dropped, the answer is on its way.
    if (isDirectMessage(event) && !header("x-slack-retry-num")) {
      void answerDirectMessage(app, deps, {
        teamId: body.team_id,
        slackUserId: event.user,
        channel: event.channel,
        text: event.text ?? "",
      }).catch((err) => req.log.warn({ err }, "slack bot failed"));
    }
    if (event.type === "app_uninstalled" || event.type === "tokens_revoked")
      await forgetUninstalled(deps, body.team_id, event.type);
    return reply.code(200).send();
  });
}

/** The event inside one of Slack's event callbacks. */
interface SlackEvent {
  type?: string;
  user?: string;
  tab?: string;
  channel?: string;
  channel_type?: string;
  text?: string;
  bot_id?: string;
  subtype?: string;
}

/** A person's own direct message to the app: not a bot's, not an edit or other subtype. */
const isDirectMessage = (event: SlackEvent): event is SlackEvent & { user: string; channel: string } =>
  !!(
    event.type === "message" &&
    event.channel_type === "im" &&
    !event.bot_id &&
    !event.subtype &&
    event.user &&
    event.channel
  );

/** The app left the workspace: the organisation's installation is forgotten. */
async function forgetUninstalled(deps: Deps, teamId: string, eventType: string) {
  const [row] = await deps.sql<
    { tenantId: string }[]
  >`select tenant_id from slack_installations where team_id = ${teamId}`;
  if (row)
    await withTenant(deps.sql, { tenantId: row.tenantId }, async (tx) => {
      await forgetInstallation(tx, row.tenantId);
      await audit(tx, {
        tenantId: row.tenantId,
        actorId: null,
        action: "slack.uninstalled",
        details: { event: eventType },
      });
    });
}
