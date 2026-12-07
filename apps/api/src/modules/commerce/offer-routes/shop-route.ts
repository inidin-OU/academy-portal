/** The organisation's course offers as its page shows them to signed-in visitors, with the seller and VAT note. */
import { z } from "zod";
import type { PublicCourseOffers } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { notFound } from "../../../errors.js";
import { publishedBySlug } from "../../organisation/repo.js";
import { misdirected } from "../../../cells/directory.js";
import { vatNoteOf } from "../../../payments/vat-note.js";
import { offerView, type OfferRow } from "../offers.js";
import { confirmationsOf } from "../withdrawal-confirmations.js";
import type { OfferRoutesContext } from "./shared.js";

/** Registers the public list of an organisation's published course offers. */
export function registerOfferShopRoute(ctx: OfferRoutesContext) {
  const { app, deps, sql } = ctx;
  // Signed in only (ADR 0337), like the organisation's page it belongs to.
  app.get("/v1/public/orgs/:slug/course-offers", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    const { slug } = z.object({ slug: z.string().min(1).max(80) }).parse(req.params);
    const entry = await deps.directory.lookupSlug(slug);
    if (entry && !deps.directory.isLocal(entry.cellId)) {
      const cell = deps.directory.cell(entry.cellId);
      if (cell) return reply.code(421).send(misdirected(cell));
    }
    const org = await publishedBySlug(sql, slug);
    if (!org) throw notFound("organisation");
    return withTenant(sql, { tenantId: org.id }, async (tx): Promise<PublicCourseOffers> => {
      const rows = await tx<OfferRow[]>`select * from course_offers o where status = 'published' and not exists (
        select 1 from course_offer_courses oc join courses c on c.id = oc.course_id where oc.offer_id = o.id
          and (c.status <> 'published' or not c.listed_publicly or c.deactivated_at is not null or c.kind <> 'course')) order by created_at desc`;
      // Offers are always sold by the organisation itself: its seat and choice decide the boxes (ADR 0285).
      return {
        offers: rows.map(offerView),
        seller: org.name,
        waiverConfirmations: (await confirmationsOf(tx)).apply,
        vat: { mode: "included", reason: null },
      };
    }).then(async (r) => ({
      ...r,
      vat: await vatNoteOf(sql, deps.config, { tenantId: org.id, kind: "course", own: true }),
    }));
  });
}
