/**
 * The organisation's own look and portal domain: branding, logo, domain proof, the public reads of a look and the
 * sign-in handoff to a portal's own domain. One registrar calls the parts below in route order on one scope.
 */
import { createHash, randomBytes } from "node:crypto";
import { scanUpload } from "../../security/upload-scan.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { z } from "zod";
import {
  SaveBranding,
  SavePortalDomain,
  PortalHostname,
  PortalHandoff,
  RedeemPortalHandoff,
  can,
  type Role,
  type BrandingView,
  type PortalContext,
} from "@academy/contracts";
import type { Services } from "../../services.js";
import type { Config } from "../../config.js";
import { withTenant, isUniqueViolation, type Tx } from "../../db/client.js";
import { requirePermission } from "../../auth/plugin.js";
import { HttpError, forbidden, parseBody } from "../../errors.js";
import { limit } from "../../auth/ratelimit.js";
import { audit } from "../../compliance/audit.js";
import { operatorSettings, operatorView } from "../../operator/operator.js";
import {
  brandOf,
  domainView,
  activePortal,
  portalBrand,
  permittedHostname,
  publicBrand,
  type DomainRow,
} from "./branding.js";
import { relayOrigins } from "../../relay/sessions.js";
import { TooLargeError } from "../../storage/store.js";
import { imageTypeOf, readAll } from "../../storage/images.js";
import { MAX_LOGO_BYTES, newKey } from "./routes.js";
import { rtcUrls } from "../../realtime/rtc-targets.js";

/** What the branding route parts share, built once per registration. */
interface BrandingContext {
  s: Services;
  config: Config;
  admins: { preHandler: (FastifyInstance["authenticate"] | ReturnType<typeof requirePermission>)[] };
  actor: (tx: Tx, req: FastifyRequest) => Promise<void>;
  view: (tx: Tx, tenantId: string) => Promise<BrandingView>;
}

/** The organisation's look: read and save it. */
function registerBrandingLook(app: FastifyInstance, { s, admins, actor, view }: BrandingContext) {
  app.get("/v1/admin/branding", admins, (req) =>
    withTenant(s.sql, { tenantId: req.user.tid }, async (tx) => {
      await actor(tx, req);
      return view(tx, req.user.tid);
    }),
  );
  app.put("/v1/admin/branding", admins, async (req) => {
    const b = parseBody(SaveBranding, req.body);
    return withTenant(s.sql, { tenantId: req.user.tid }, async (tx) => {
      await actor(tx, req);
      // An optional colour that was not sent keeps its saved value (ADR 0403); null resets it to the platform's.
      const [old] = await tx<
        { accentColor: string | null; navColor: string | null; headerColor: string | null }[]
      >`select accent_color,nav_color,header_color
        from portal_branding where tenant_id=${req.user.tid}`;
      const colour = (k: "accentColor" | "navColor" | "headerColor") =>
        b[k] === undefined ? (old?.[k] ?? null) : b[k];
      await tx`insert into portal_branding(tenant_id,enabled,title,primary_color,accent_color,nav_color,header_color,welcome,email_footer)
        values(${req.user.tid},${b.enabled},${b.title},${b.primaryColor},${colour("accentColor")},${colour("navColor")},${colour("headerColor")},${b.welcome},${b.emailFooter})
        on conflict(tenant_id) do update set enabled=excluded.enabled,title=excluded.title,primary_color=excluded.primary_color,
        accent_color=excluded.accent_color,nav_color=excluded.nav_color,header_color=excluded.header_color,
        welcome=excluded.welcome,email_footer=excluded.email_footer,updated_at=now()`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "portal.branding_changed",
        details: { enabled: b.enabled },
      });
      return view(tx, req.user.tid);
    });
  });
}

/** The portal's own logo: its body parsers, upload and removal. */
function registerPortalLogo(app: FastifyInstance, { s, admins, actor, view }: BrandingContext) {
  // The portal's own logo (ADR 0403): a raster image only (JPEG, PNG, WebP; checked by content, never SVG).
  for (const type of ["image/jpeg", "image/png", "image/webp"])
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  async function setPortalLogo(req: FastifyRequest, key: string | null) {
    const [old, next] = await withTenant(s.sql, { tenantId: req.user.tid }, async (tx) => {
      await actor(tx, req);
      const [b] = await tx<
        { portalLogoKey: string | null }[]
      >`select portal_logo_key from portal_branding where tenant_id=${req.user.tid}`;
      const [t] = await tx<{ name: string }[]>`select name from tenants where id=${req.user.tid}`;
      // The look itself stays as it was: a new row starts switched off, under the organisation's name.
      await tx`insert into portal_branding(tenant_id,title,portal_logo_key) values(${req.user.tid},${t!.name.slice(0, 80)},${key})
        on conflict(tenant_id) do update set portal_logo_key=excluded.portal_logo_key,updated_at=now()`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: key ? "portal.logo_changed" : "portal.logo_removed",
      });
      return [b?.portalLogoKey ?? null, await view(tx, req.user.tid)] as const;
    });
    if (old && old !== key) await s.store.deletePrefix(old);
    return next;
  }
  app.put("/v1/admin/branding/logo", { ...admins, bodyLimit: MAX_LOGO_BYTES + 1024 }, async (req) => {
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_LOGO_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "the logo is larger than 2 MB");
      throw err;
    }
    const kind = imageTypeOf(bytes);
    if (!kind) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP image");
    await scanUpload(bytes, "portal logo");
    const key = newKey(req.user.tid, kind.ext);
    await s.store.put(key, bytes);
    try {
      return await setPortalLogo(req, key);
    } catch (err) {
      await s.store.deletePrefix(key);
      throw err;
    }
  });
  app.delete("/v1/admin/branding/logo", admins, (req) => setPortalLogo(req, null));
}

/** The portal's own domain: add it, prove it by DNS, remove it. */
function registerPortalDomain(app: FastifyInstance, { s, config, admins, actor, view }: BrandingContext) {
  app.put("/v1/admin/branding/domain", admins, async (req) => {
    const { hostname } = parseBody(SavePortalDomain, req.body);
    if (!permittedHostname(hostname, config)) throw new HttpError(400, "portal_reserved", "this hostname is reserved");
    try {
      return await withTenant(s.sql, { tenantId: req.user.tid }, async (tx) => {
        await actor(tx, req);
        const [old] = await tx<DomainRow[]>`select * from portal_domains where tenant_id=${req.user.tid}`;
        if (old?.hostname === hostname) return view(tx, req.user.tid);
        // Replacing an active domain requires explicit removal first.
        if (old) throw new HttpError(409, "portal_remove_first", "remove the existing domain first");
        await tx`insert into portal_domains(tenant_id,hostname,proof) values(${req.user.tid},${hostname},${randomBytes(32).toString("base64url")})`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "portal.domain_added",
          details: { hostname },
        });
        return view(tx, req.user.tid);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, "portal_claimed", "this hostname is already registered");
      throw e;
    }
  });
  app.post("/v1/admin/branding/domain/verify", admins, async (req) => {
    await limit(s.redis, "portal-verify:" + req.user.tid, 20, 3600);
    return s.portals.edit(s.sql, req.user.tid, async (tx) => {
      await actor(tx, req);
      const [d] = await tx<DomainRow[]>`select * from portal_domains where tenant_id=${req.user.tid} for update`;
      if (!d) throw new HttpError(404, "not_found", "domain not found");
      let records: string[] = [];
      try {
        records = (await s.dns.resolveTxt("_academy-portal." + d.hostname)).map((r) => r.join(""));
      } catch {
        throw new HttpError(409, "portal_dns", "the DNS proof is not available yet");
      }
      if (!records.includes("academy-portal=" + d.proof))
        throw new HttpError(409, "portal_dns", "the DNS proof does not match");
      await tx`update portal_domains set requested=true,status='verified',verified_at=now(),checked_at=null,valid_until=null,error=null,updated_at=now() where tenant_id=${req.user.tid}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "portal.domain_verified",
        details: { hostname: d.hostname },
      });
      return { value: await view(tx, req.user.tid), change: { hostname: d.hostname, cellId: config.cell.id } };
    });
  });
  app.delete("/v1/admin/branding/domain", admins, async (req) =>
    s.portals.edit(s.sql, req.user.tid, async (tx) => {
      await actor(tx, req);
      const [d] = await tx<DomainRow[]>`delete from portal_domains where tenant_id=${req.user.tid} returning *`;
      if (d) {
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "portal.domain_removed",
          details: { hostname: d.hostname },
        });
      }
      return { value: await view(tx, req.user.tid), ...(d && { change: { hostname: d.hostname } }) };
    }),
  );
}

/** The look as a signed-in person, a sign-in page and the web app see it, and the provisioner's readiness proof. */
function registerBrandingReads(app: FastifyInstance, { s, config }: BrandingContext) {
  app.get("/v1/me/branding", { preHandler: [app.authenticate] }, async (req) => {
    // Free learners of the platform see no organisation's look, also inside a course of one (ADR 0403):
    // their learner record there is external, their account the platform's.
    const [me] = await s.sql<
      { free: boolean }[]
    >`select u.external and u.account_id is not null and exists(select 1 from accounts a where a.id=u.account_id and a.tenant_id is null) as free from users u where u.id=${req.user.sub}`;
    if (me?.free) return { branding: null };
    return withTenant(s.sql, { tenantId: req.user.tid }, async (tx) => ({
      branding: publicBrand(await brandOf(tx, req.user.tid)),
    }));
  });
  app.get("/v1/public/orgs/:slug/branding", async (req) => {
    const { slug } = z.object({ slug: z.string().max(100) }).parse(req.params);
    const [t] = await s.sql<{ id: string }[]>`select id from tenants where slug=${slug}`;
    if (!t) throw new HttpError(404, "not_found", "organisation not found");
    return withTenant(s.sql, { tenantId: t.id }, async (tx) => ({ branding: publicBrand(await brandOf(tx, t.id)) }));
  });
  app.get("/v1/portal/context", async (req) => {
    const { host } = z.object({ host: z.string().max(253) }).parse(req.query);
    const standard =
      ["localhost", "127.0.0.1", "[::1]"].includes(host) ||
      [config.webUrl, ...config.corsOrigins].some((u) => new URL(u).hostname === host);
    // Where the browser may connect (the web app's connect-src, ADR 0334): our API cells, our media servers in use
    // (ADR 0477) and our relay nodes; no provider.
    const connectUrls = [
      ...new Set([
        config.cell.apiUrl,
        ...config.cells.map((c) => c.apiUrl),
        ...rtcUrls(s, config),
        ...(await relayOrigins(s.sql)),
      ]),
    ];
    const base = {
      apiUrl: config.cell.apiUrl,
      webUrl: config.webUrl,
      contentUrl: config.scorm.contentUrl,
      connectUrls,
      operator: operatorView(await operatorSettings(s.sql)),
    };
    if (standard) return { ...base, custom: false, branding: null } satisfies PortalContext;
    const domain = PortalHostname.safeParse(host);
    const d = domain.success ? await activePortal(s.sql, s.portals, domain.data) : null;
    if (!d) throw new HttpError(404, "portal_unavailable", "this portal domain is not active");
    // The API on the portal's own domain (ADR 0371): its session cookie is first-party there.
    const own = `https://${d.hostname}`;
    return {
      ...base,
      apiUrl: own,
      connectUrls: [own, ...base.connectUrls],
      custom: true,
      branding: publicBrand(await portalBrand(s.sql, d)),
    } satisfies PortalContext;
  });
  // Public readiness marker: no credentials; the provisioner checks the TLS certificate AND this proof.
  app.get("/v1/portal/probe", async (req) => {
    const { host } = z.object({ host: PortalHostname }).parse(req.query);
    const claim = await s.portals.find(host);
    if (!claim) throw new HttpError(404, "not_found", "domain not found");
    const [d] = await s.sql<DomainRow[]>`select d.* from portal_domains d join tenants t on t.id=d.tenant_id
      where d.hostname=${host} and d.tenant_id=${claim.tenantId} and d.requested and d.verified_at is not null`;
    if (!d) throw new HttpError(404, "not_found", "domain not found");
    return { proof: d.proof };
  });
}

/** The sign-in handoff from the platform's address to a portal's own domain. */
function registerPortalHandoff(app: FastifyInstance, { s }: BrandingContext) {
  app.post("/v1/portal/handoff", { preHandler: [app.authenticate] }, async (req) => {
    const { hostname, challenge } = parseBody(PortalHandoff, req.body);
    await limit(s.redis, "portal-handoff:" + req.user.sub, 30, 300);
    const d = await activePortal(s.sql, s.portals, hostname);
    if (!d || d.tenantId !== req.user.tid) throw forbidden();
    const [member] = await s.sql<
      { own: boolean }[]
    >`select coalesce(a.tenant_id=u.tenant_id,false) as own from users u left join accounts a on a.id=u.account_id
      where u.id=${req.user.sub} and u.tenant_id=${d.tenantId} and u.erased_at is null and u.suspended_at is null`;
    if (!member) throw forbidden();
    // A platform account (a free learner from the catalogue) signs in on the platform's own address only:
    // the organisation holds the DNS of its domain, and a server of its own
    // there would get the session. Its own accounts may go on to its domain.
    if (!member.own)
      throw new HttpError(403, "platform_account", "platform accounts sign in on the platform's own address");
    // The existing session token stays server-side until the original browser proves possession.
    // The web app sends the handle of its cookie (ADR 0371): what is kept is the session behind it,
    // never the handle, which means nothing on the portal's own domain.
    const sent = req.headers.authorization?.replace(/^Bearer /i, "");
    const token = sent ? await app.sessionToken(req, sent) : null;
    if (!token || req.user.via) throw forbidden();
    const ticket = randomBytes(32).toString("base64url");
    await s.redis.set(
      "portal-handoff:" + ticket,
      JSON.stringify({ hostname, challenge, token, tenantId: req.user.tid, proof: d.proof }),
      "EX",
      60,
    );
    return { url: "https://" + hostname + "/auth/portal#ticket=" + ticket };
  });
  app.post("/v1/portal/redeem", async (req, reply) => {
    const { ticket, verifier } = parseBody(RedeemPortalHandoff, req.body);
    await limit(s.redis, "portal-redeem:" + req.ip, 60, 300);
    const raw = await s.redis.getdel("portal-handoff:" + ticket);
    if (!raw) throw new HttpError(401, "portal_handoff", "this sign-in handoff has expired");
    const saved = JSON.parse(raw) as {
      hostname: string;
      challenge: string;
      token: string;
      tenantId: string;
      proof: string;
    };
    const d = await activePortal(s.sql, s.portals, saved.hostname);
    if (
      !d ||
      d.tenantId !== saved.tenantId ||
      d.proof !== saved.proof ||
      req.headers.origin !== "https://" + saved.hostname ||
      createHash("sha256").update(verifier).digest("base64url") !== saved.challenge
    )
      throw forbidden();
    req.headers.authorization = "Bearer " + saved.token;
    await app.authenticate(req, reply);
    if (reply.sent) return reply;
    const [member] =
      await s.sql`select u.id from users u join accounts a on a.id=u.account_id and a.tenant_id=u.tenant_id
      where u.id=${req.user.sub} and u.tenant_id=${d.tenantId} and u.erased_at is null and u.suspended_at is null`;
    if (!member) throw forbidden();
    return { token: saved.token };
  });
}

/** The branding routes, registered in this order on one scope that answers with `cache-control: no-store`. */
export async function brandingRoutes(
  app: FastifyInstance,
  { services: s, config }: { services: Services; config: Config },
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });
  async function actor(tx: Tx, req: FastifyRequest) {
    const [u] = await tx<
      { roles: Role[]; external: boolean }[]
    >`select roles,external from users where id=${req.user.sub}
      and erased_at is null and suspended_at is null for share`;
    if (!u || u.external || !can(u, "manageOrg")) throw forbidden();
    // One lock also protects the absence of a settings/domain row.
    await tx`select id from tenants where id=${req.user.tid} for update`;
  }
  async function view(tx: Tx, tenantId: string): Promise<BrandingView> {
    const [d] = await tx<DomainRow[]>`select * from portal_domains where tenant_id=${tenantId}`;
    return { branding: await brandOf(tx, tenantId), domain: domainView(d, config) };
  }
  const ctx: BrandingContext = { s, config, admins, actor, view };
  registerBrandingLook(app, ctx);
  registerPortalLogo(app, ctx);
  registerPortalDomain(app, ctx);
  registerBrandingReads(app, ctx);
  registerPortalHandoff(app, ctx);
}
