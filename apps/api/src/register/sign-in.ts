/** Who may call: CORS for the web app's origins, websockets, the sign-in plugin (tokens, the learning app's access tokens, revocation), the audience guard and cookie sessions. */
import type { FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { checkTokenBinding, DPOP_CHALLENGE } from "../auth/dpop.js";
import { lmsGuestAllows } from "../auth/lms-guests.js";
import { authPlugin, revokeSession } from "../auth/plugin.js";
import { limit } from "../auth/ratelimit.js";
import { orgAdminPaused } from "../auth/two-factor.js";
import { misdirected } from "../cells/directory.js";
import { personalAcademy } from "../commons/academy.js";
import { companionHome } from "../companion/home.js";
import { ownApiUrls } from "../config-host-move.js";
import { HttpError } from "../errors.js";
import { cookieSessionRoutes } from "../modules/auth/cookie-session-routes.js";
import { scopeOfRequest } from "../modules/mcp/scopes.js";
import { resolveToken, tokenCell } from "../modules/mcp/tokens.js";
import { installAudienceGuard } from "../modules/organisation/audience-guard.js";
import { activePortal } from "../modules/organisation/branding.js";
import { revokedBeforeOf } from "../auth/revocation.js";
import type { AppContext } from "./context.js";

/** The learning app's calls per person and minute (ADR 0344): its REST calls, and apart from them its media downloads. */
export const APP_API_PER_MINUTE = 600;
/** The learning app's media downloads per person and minute. */
export const APP_MEDIA_PER_MINUTE = 6000;
/** Registers CORS, websockets, the sign-in plugin, the audience guard and cookie sessions. */
export async function registerSignIn(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  /** The web app's own origins: the CORS list and the active portal domains (ADR 0371 takes session cookies from these only). */
  const webOrigin = async (origin: string | undefined): Promise<boolean> => {
    if (!origin) return false;
    if (config.corsOrigins.includes(origin)) return true;
    try {
      const u = new URL(origin);
      return (
        u.protocol === "https:" &&
        u.origin === origin &&
        !u.port &&
        !!(await activePortal(services.sql, services.portals, u.hostname))
      );
    } catch {
      return false;
    }
  };
  await app.register(cors, {
    origin: async (origin: string | undefined) => !origin || (await webOrigin(origin)),
    credentials: true,
    // The plugin's default allows only GET/HEAD/POST; browsers then block the
    // cross-origin PUT/PATCH/DELETE calls the web app makes (uploads, progress, edits).
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
  });
  await app.register(websocket, { options: { maxPayload: 512 * 1024 } });
  await app.register(authPlugin, {
    key: config.keys.session,
    ttl: config.jwtTtl,
    webOrigin,
    wrongCell: (cid) => {
      if (services.directory.isLocal(cid)) return null;
      const cell = services.directory.cell(cid!);
      return cell ? misdirected(cell) : { error: "unknown_cell", message: "this token was issued by an unknown cell" };
    },
    adminPaused: (claims) => orgAdminPaused(services.sql, config.allowSignup, claims),
    scopeOf: scopeOfRequest,
    // The learning app's own client on the REST API (ADR 0344): the same token check as MCP's, per request.
    accessToken: async (token, req, scheme) => {
      const cell = tokenCell(token);
      if (!cell) return null;
      if (!services.directory.isLocal(cell)) {
        const home = services.directory.cell(cell);
        return home ? { status: 421, body: misdirected(home) } : null;
      }
      const claims = await resolveToken(services.sql, token, config.cell.id);
      if (!claims) return null;
      // A paired device's token works only with a fresh proof of its key (ADR 0363).
      try {
        await checkTokenBinding(services.redis, { req, apiUrl: ownApiUrls(config, ""), scheme, token, claims });
      } catch (err) {
        if (err instanceof HttpError)
          return {
            status: err.statusCode,
            body: { error: err.code, message: err.message },
            headers: { "www-authenticate": DPOP_CHALLENGE },
          };
        throw err;
      }
      // Media downloads (pictures, files, a film's HLS segments for an offline copy) have their own, much
      // larger bucket: a long film alone is hundreds of segments, and must not block the app's other calls.
      if (req.mediaRequest && (req.method === "GET" || req.method === "HEAD"))
        await limit(services.redis, `app-media:${claims.sub}`, APP_MEDIA_PER_MINUTE, 60);
      else await limit(services.redis, `app-api:${claims.sub}`, APP_API_PER_MINUTE, 60);
      return { claims };
    },
    // A free learner's companion, in their own session (ADR 0340) and inside an organisation's course
    // (ADR 0352): their one learner record in the personal academy.
    companionClaims: (claims) => companionHome(services.sql, () => personalAcademy(services.sql, config.cell), claims),
    // A session from a foreign LMS: the course it launched and nothing else.
    lmsGuestAllows: lmsGuestAllows(services.sql),
    revokedBefore: revokedBeforeOf(services),
  });
  // Selling only for organisations with outside participants (ADR 0485), named before any sales route.
  installAudienceGuard(app, services.sql);
  await app.register(cookieSessionRoutes, { revokeSession: (claims) => revokeSession(services.redis, claims) });
}
