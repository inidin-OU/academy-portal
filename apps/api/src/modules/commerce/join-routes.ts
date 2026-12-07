import type { FastifyInstance } from "fastify";
import { forbidden, HttpError } from "../../errors.js";
import { sessionIssuer } from "../../auth/session.js";
import { platformPolicy } from "../../auth/platform.js";
import { requireOwnSession } from "../../compliance/consents.js";
import { org } from "./catalogue.js";
import type { Commerce } from "./context.js";
import { addMember, assertMayEnter, joinedInApp, joiningAccount, JoinRequest, membershipOf } from "./joining.js";
import { SlugParams } from "./schemas.js";

/** Joining an organisation from its public pages. */
export function joinRoutes(app: FastifyInstance, c: Commerce) {
  const issue = sessionIssuer(app, c.sql, c.directory.self.id, platformPolicy(c.sql, c.config.allowSignup));

  /**
   * Someone with an account joins an organisation from its public pages, as a customer (student),
   * and gets a session there to enrol, buy or register: one account, many organisations. A
   * membership they already have is entered instead.
   */
  app.post("/v1/public/orgs/:slug/join", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    const { slug } = SlugParams.parse(req.params);
    const body = JoinRequest.parse(req.body ?? {});
    // The consent to the organisation's offers is the person's own (ADR 0293): never by an access token.
    if (body.contactConsent) requireOwnSession(req.user);
    // Access tokens (MCP) act in their own organisation only; the person's own app joins free offers (ADR 0379).
    if (req.user.via && !req.user.app) throw forbidden();
    const o = await org(c, slug, reply);
    if (!o) return;
    const account = await joiningAccount(c.sql, req.user);
    const existing = await membershipOf(c.sql, o.id, account.id);
    if (existing) {
      await assertMayEnter(c, existing, account, req.user.sso);
      return req.user.app ? joinedInApp(o) : issue(existing, { sso: req.user.sso === existing.tenantId });
    }
    // An organisation's own account learns there only (ADR 0023); elsewhere people learn with a platform account.
    if (account.tenantId)
      throw new HttpError(409, "organisation_account", "this account belongs to its organisation alone");
    const user = await addMember(c, o, account, body);
    await c.identities.add(account.email, { tenantId: o.id, userId: user.id, cellId: c.directory.self.id });
    // The app gets no web session: it enters the organisation by token exchange with its device's key (ADR 0381).
    return reply.status(201).send(req.user.app ? joinedInApp(o) : await issue(user));
  });
}
