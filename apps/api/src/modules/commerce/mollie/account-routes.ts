/**
 * Admin → Sales: the organisation's Mollie account, its view, Klarna on its own account, connecting it through
 * Mollie's OAuth (with Mollie's redirect back) and disconnecting it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MollieOwnOptionsRequest, type MollieAccountView } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { offeredProviders, routeOf, termsOf } from "../../../payments/marketplace.js";
import {
  accessTokenOf,
  forgetAccessToken,
  mollieOrganisation,
  mollieView,
} from "../../../payments/marketplace-mollie.js";
import {
  allowsSubscriptions,
  authorizeUrl,
  currentOrganization,
  firstProfile,
  onboardingStatus,
  revokeToken,
  tokens,
} from "../../../payments/mollie.js";
import { mollieOffersInUse } from "../offers-mollie.js";
import type { MollieContext } from "./common.js";
import type { OwnMollie } from "./own.js";

/** Whether the organisation may use Mollie at all, and its account as Admin → Sales shows it. */
function accountView(app: FastifyInstance, ctx: MollieContext, ownHelpers: OwnMollie) {
  const { deps, sql, config, appReady } = ctx;
  const { allowedOwn, ownKlarnaOf } = ownHelpers;
  // In the marketplace only where the platform can run it for the organisation's sale model (what can't be done
  // isn't offered).
  const allowedMarketplace = async (tenantId: string) =>
    (await routeOf(sql, tenantId)).allowed.marketplace &&
    (await offeredProviders(sql, config, tenantId)).includes("mollie");
  const allowed = async (tenantId: string) => (await allowedMarketplace(tenantId)) || (await allowedOwn(tenantId));
  const view = async (tenantId: string, fresh = false): Promise<MollieAccountView> => {
    const [ok, terms, org, r, own, ownKlarna] = await Promise.all([
      allowed(tenantId),
      termsOf(sql, tenantId),
      mollieOrganisation(sql, tenantId),
      routeOf(sql, tenantId),
      allowedOwn(tenantId),
      ownKlarnaOf(tenantId),
    ]);
    let status = org?.status ?? null;
    if (org && fresh && appReady()) {
      status = await accessTokenOf(deps, tenantId)
        .then((t) => onboardingStatus(config.mollie!, t))
        .catch((err: unknown) => {
          app.log.warn({ err, tenantId }, "mollie onboarding not read");
          return status;
        });
      if (status)
        await sql`update organisation_payments set mollie_status = ${sql.json(status as never)} where tenant_id = ${tenantId}`;
    }
    return {
      ...mollieView(
        { allowed: ok, platformReady: !!config.mollie && appReady(), saleModel: terms.saleModel },
        org ? { organizationId: org.organizationId, status } : null,
      ),
      // What the account is for now: the organisation's own sales where it sells with its own account.
      use: r.route === "own" || (own && r.route !== "marketplace") ? "own" : "marketplace",
      ownKlarna,
      // Course subscriptions need the scopes asked for since ADR 0270: older connections connect again.
      subscriptions: org ? allowsSubscriptions(org.scopes) : false,
    };
  };
  return { allowed, view };
}

/** The OAuth state's signature and the page in Admin → Sales the admin comes back to. */
function oauthHelpers(ctx: MollieContext) {
  const { config } = ctx;
  /** The OAuth state: the organisation and the admin, until when, signed. */
  const sigUnder = (key: string, payload: string) =>
    createHmac("sha256", key).update(`mollie-oauth:${payload}`).digest("base64url");
  const stateSig = (payload: string) => sigUnder(config.keys.mollieState.key, payload);
  /** Whether the state is signed: with the state key, or the old one during the switch's overlap (ADR 0619). */
  const stateSigned = (payload: string, sig: string) => {
    const given = Buffer.from(sig);
    return config.keys.mollieState.accepted().some((key) => {
      const expected = Buffer.from(sigUnder(key, payload));
      return expected.length === given.length && timingSafeEqual(expected, given);
    });
  };
  const doneUrl = (result: string) => `${config.webUrl}/admin/sales?mollie=${result}#payments`;
  return { stateSig, stateSigned, doneUrl };
}

type View = ReturnType<typeof accountView>;
type OAuth = ReturnType<typeof oauthHelpers>;

/** Klarna on the own account, the account's view, and sending the admin to Mollie's consent screen. */
function registerOwnViewAndConnect(app: FastifyInstance, ctx: MollieContext, v: View, oauth: OAuth, own: OwnMollie) {
  const { sql, config, admins, redirectUri, appReady } = ctx;
  const { allowed, view } = v;
  const { stateSig } = oauth;
  const { allowedOwn } = own;

  /** Klarna on the organisation's own Mollie account (ADR 0268): it turns it on at Mollie and says so here. */
  app.put("/v1/admin/marketplace/mollie/own", admins, async (req): Promise<MollieAccountView> => {
    const { klarna } = parseBody(MollieOwnOptionsRequest, req.body);
    const user = req.user;
    if (!(await allowedOwn(user.tid)))
      throw new HttpError(
        409,
        "mollie_not_allowed",
        "the platform doesn't let the organisation sell with Mollie on its own account",
      );
    await sql`insert into organisation_payments (tenant_id, own_klarna) values (${user.tid}, ${klarna})
      on conflict (tenant_id) do update set own_klarna = excluded.own_klarna`;
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      audit(tx, { tenantId: user.tid, actorId: user.sub, action: "payments.own_mollie_klarna", details: { klarna } }),
    );
    return view(user.tid);
  });

  app.get("/v1/admin/marketplace/mollie", admins, async (req): Promise<MollieAccountView> => view(req.user.tid, true));

  /** Sends the admin to Mollie's consent screen; Mollie returns to the redirect address with a code. */
  app.post("/v1/admin/marketplace/mollie/connect", admins, async (req): Promise<{ url: string }> => {
    const user = req.user;
    if (!(await allowed(user.tid)))
      throw new HttpError(
        409,
        "mollie_not_allowed",
        "the platform doesn't sell or pay this organisation through Mollie",
      );
    if (!config.mollie || !appReady())
      throw new HttpError(409, "mollie_not_configured", "the platform has no Mollie app to connect accounts");
    const payload = `${user.tid}.${user.sub}.${Math.floor(Date.now() / 1000) + 900}`;
    return {
      url: authorizeUrl(config.mollie, {
        state: `${payload}.${stateSig(payload)}`,
        redirectUri: redirectUri(),
        locale: req.headers["accept-language"]?.slice(0, 2) ?? null,
      }),
    };
  });
}

/** Mollie's redirect after the consent screen: the code becomes the organisation's tokens. */
function registerOAuthReturn(app: FastifyInstance, ctx: MollieContext, oauth: OAuth) {
  const { deps, sql, config, redirectUri, appReady } = ctx;
  const { stateSigned, doneUrl } = oauth;

  /** Mollie's redirect after the consent screen: the code becomes the organisation's tokens. */
  app.get("/v1/payments/mollie/oauth", async (req, reply) => {
    const q = z
      .object({
        code: z.string().max(500).optional(),
        state: z.string().max(400),
        error: z.string().max(100).optional(),
      })
      .parse(req.query);
    const parts = q.state.split(".");
    if (parts.length !== 4) throw notFound("authorisation");
    const [tenantId, userId, exp, sig] = parts as [string, string, string, string];
    const payload = `${tenantId}.${userId}.${exp}`;
    if (Number(exp) < Date.now() / 1000 || !stateSigned(payload, sig)) throw notFound("authorisation");
    if (q.error || !q.code) return reply.redirect(doneUrl("cancelled"), 302);
    const mollie = config.mollie;
    if (!mollie || !appReady()) return reply.redirect(doneUrl("error"), 302);
    try {
      const t = await tokens(mollie, { code: q.code, redirectUri: redirectUri() });
      const [org, status, profileId] = await Promise.all([
        currentOrganization(mollie, t.accessToken),
        onboardingStatus(mollie, t.accessToken),
        firstProfile(mollie, t.accessToken),
      ]);
      const [taken] =
        await sql`select 1 from organisation_payments where mollie_organization = ${org.id} and tenant_id <> ${tenantId}`;
      // Another Mollie account can't take over while this one still runs course purchases (ADR 0270).
      const inUse = !taken && (await mollieOffersInUse(sql, tenantId, org.id));
      if (taken || inUse) {
        // The authorisation just given isn't kept.
        await revokeToken(mollie, t.refreshToken).catch((err: unknown) =>
          req.log.warn({ err }, "mollie token not revoked"),
        );
        return reply.redirect(doneUrl(taken ? "taken" : "inUse"), 302);
      }
      forgetAccessToken(tenantId);
      await sql`insert into organisation_payments (tenant_id, mollie_organization, mollie_refresh_token, mollie_profile_id, mollie_status, mollie_scopes, mollie_connected_at)
        values (${tenantId}, ${org.id}, ${deps.kms.sealSecret(t.refreshToken)}, ${profileId}, ${sql.json(status as never)}, ${t.scope}, now())
        on conflict (tenant_id) do update set mollie_organization = excluded.mollie_organization, mollie_refresh_token = excluded.mollie_refresh_token,
          mollie_profile_id = excluded.mollie_profile_id, mollie_status = excluded.mollie_status, mollie_scopes = excluded.mollie_scopes,
          mollie_connected_at = excluded.mollie_connected_at`;
      await withTenant(sql, { tenantId }, (tx) =>
        audit(tx, {
          tenantId,
          actorId: userId,
          action: "marketplace.mollie_connected",
          details: { organizationId: org.id },
        }),
      );
      return reply.redirect(doneUrl("done"), 302);
    } catch (err) {
      req.log.error({ err }, "mollie authorisation failed");
      return reply.redirect(doneUrl("error"), 302);
    }
  });
}

/** Disconnecting the organisation's Mollie account. */
function registerDisconnect(app: FastifyInstance, ctx: MollieContext, v: View) {
  const { deps, sql, config, admins, appReady } = ctx;
  const { view } = v;

  /** Disconnects the organisation's Mollie account: the platform's access is withdrawn at Mollie too. */
  app.delete("/v1/admin/marketplace/mollie", admins, async (req): Promise<MollieAccountView> => {
    const user = req.user;
    const org = await mollieOrganisation(sql, user.tid);
    if (!org) throw notFound("Mollie account");
    // Its running course subscriptions charge on this account: Academy must still read them (ADR 0270).
    if (await mollieOffersInUse(sql, user.tid))
      throw new HttpError(409, "mollie_in_use", "this Mollie account still runs course purchases; cancel them first");
    if (config.mollie && appReady()) {
      await revokeToken(config.mollie, deps.kms.openSecret(org.refreshToken)).catch((err: unknown) =>
        app.log.warn({ err }, "mollie token not revoked"),
      );
    }
    forgetAccessToken(user.tid);
    // Its own sales go back to Stripe: Mollie can't take them any more (ADR 0268).
    await sql`update organisation_payments set mollie_organization = null, mollie_refresh_token = null, mollie_profile_id = null, mollie_status = null,
      mollie_scopes = null, mollie_connected_at = null, own_klarna = false, own_provider = case when own_provider = 'mollie' then 'stripe' else own_provider end
      where tenant_id = ${user.tid}`;
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "marketplace.mollie_disconnected",
        details: { organizationId: org.organizationId },
      }),
    );
    return view(user.tid);
  });
}

/** Admin → Sales: the organisation's Mollie account, its routes in this order. */
export function registerMollieAccountRoutes(app: FastifyInstance, ctx: MollieContext, own: OwnMollie) {
  const v = accountView(app, ctx, own);
  const oauth = oauthHelpers(ctx);
  registerOwnViewAndConnect(app, ctx, v, oauth, own);
  registerOAuthReturn(app, ctx, oauth);
  registerDisconnect(app, ctx, v);
}
