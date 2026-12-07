import type { FastifyInstance } from "fastify";
import {
  DataForOrganisationQuery,
  type DataForOrganisationView,
  type OrganisationLegalDocumentView,
} from "@academy/contracts";
import { HttpError, notFound } from "../../errors.js";
import { busiestPublished } from "../organisation/repo.js";
import {
  catalogOf,
  coursePage,
  eventDetail,
  learnerData,
  legalDocument,
  org,
  servedHere,
  trainerPage,
} from "./catalogue.js";
import type { Commerce } from "./context.js";
import { CourseParams, InviteQuery, LegalDocParams, SlugParams } from "./schemas.js";

/**
 * Organisations' pages: the catalogue, courses, trainers, live sessions and legal texts. Signed in
 * only (ADR 0337): free learners register first, then browse. "Public" says that the organisation
 * put its page online for the platform's signed-in people, not that anyone can read it.
 */
export function catalogueRoutes(app: FastifyInstance, c: Commerce) {
  const signedIn = { preHandler: [app.authenticateAccount] };

  /**
   * The catalog shown on the main page: the admin console's public catalogue organisation when set. Otherwise this server's
   * published organisation (on a server with several, the one offering the most public courses).
   */
  app.get("/v1/public/home", signedIn, async (_req, reply) => {
    if (c.config.publicCatalogOrg) {
      const o = await org(c, c.config.publicCatalogOrg, reply);
      return o && catalogOf(c, o);
    }
    // Owner connection: counts across published organisations, nothing but the count leaves the query.
    const o = await busiestPublished(c.sql, c.directory.self.id);
    if (!o) throw new HttpError(404, "no_catalog", "no organisation has been set up yet");
    return catalogOf(c, o);
  });

  app.get("/v1/public/orgs/:slug", signedIn, async (req, reply) => {
    const { slug } = SlugParams.parse(req.params);
    const o = await org(c, slug, reply);
    return o && catalogOf(c, o);
  });

  /** A listed trainer's public profile page; unlisted people don't exist here. */
  app.get("/v1/public/orgs/:slug/trainers/:id", signedIn, async (req, reply) => {
    const { slug, id } = CourseParams.parse(req.params);
    const o = await org(c, slug, reply);
    if (!o) return;
    return trainerPage(c, o, id);
  });

  app.get("/v1/public/orgs/:slug/courses/:id", signedIn, async (req, reply) => {
    const { slug, id } = CourseParams.parse(req.params);
    const o = await org(c, slug, reply);
    if (!o) return;
    return coursePage(c, o, id);
  });

  /**
   * One of an organisation's legal texts on the portal's page (ADR 0350), signed in only: for
   * anyone while the organisation is listed (published, not hidden), otherwise only for people
   * signed in at it (its privacy notice for its own staff). An own text comes with its HTML, which
   * the API sanitised on saving.
   */
  app.get(
    "/v1/orgs/:slug/legal/:doc",
    { preHandler: [app.authenticateAccount] },
    async (req, reply): Promise<OrganisationLegalDocumentView | void> => {
      const params = LegalDocParams.safeParse(req.params);
      if (!params.success) throw notFound("document");
      const { slug, doc } = params.data;
      if (!(await servedHere(c.directory, slug, reply))) return;
      return legalDocument(c, slug, doc, req.user);
    },
  );

  /**
   * Before joining or booking (ADR 0312): which learning data the organisation receives for this
   * course, live session or class, with its privacy notice. Signed in only; a course or session as
   * its public page shows it, a class only to someone signed in at the organisation who may join
   * it or is in it. Information, nothing to agree to.
   */
  app.get(
    "/v1/orgs/:slug/learner-data",
    { preHandler: [app.authenticateAccount] },
    async (req, reply): Promise<DataForOrganisationView | void> => {
      const { slug } = SlugParams.parse(req.params);
      const query = DataForOrganisationQuery.safeParse(req.query);
      if (!query.success) throw new HttpError(400, "validation_failed", "ask for one course, event or class");
      const o = await org(c, slug, reply);
      if (!o) return;
      return learnerData(c, o, query.data, req.user);
    },
  );

  // ── Live events (public sessions and invite links) ──────────────────────

  app.get("/v1/public/orgs/:slug/events/:id", signedIn, async (req, reply) => {
    const { slug, id } = CourseParams.parse(req.params);
    const { invite } = InviteQuery.parse(req.query);
    const o = await org(c, slug, reply);
    if (!o) return;
    return eventDetail(c, o, id, invite);
  });
}
