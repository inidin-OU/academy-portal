/**
 * The order the organisation's picture generators are tried in (Admin → Integrations, ADR 0661): its own, or the
 * platform's default from the console. One order for photographs and covers, one for drawn pictures.
 */
import type { FastifyInstance } from "fastify";
import { pictureOrderOf, SavePictureOrderRequest, type PictureOrderView } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { ownPictureOrder, platformPictureOrder } from "../../../integrations/picture-generator.js";
import { warnIgnored } from "../../../logging/ignored.js";
import type { IntegrationContext } from "./context.js";

/** Reading and setting the organisation's order of picture generators. */
export function registerPictureOrder(app: FastifyInstance, { sql, admins }: IntegrationContext) {
  const view = async (tenantId: string): Promise<PictureOrderView> => {
    const platform = await platformPictureOrder(sql).catch(
      warnIgnored(
        "integrations.picture-order",
        "the platform's picture order couldn't be read: the default order holds",
        null,
      ),
    );
    const own = await withTenant(sql, { tenantId }, (tx) => ownPictureOrder(tx, tenantId));
    return { own, platform, effective: pictureOrderOf(own, platform) };
  };

  app.get("/v1/admin/picture-order", admins, async (req) => view(req.user.tid));

  /** Sets the organisation's own order, or null to follow the platform's. */
  app.put("/v1/admin/picture-order", admins, async (req) => {
    const { order } = parseBody(SavePictureOrderRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await tx`update tenants set picture_order = ${order ? tx.json(order as never) : null} where id = ${user.tid}`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "integration.picture_order",
        target: "integration:pictures",
        details: { order },
      });
    });
    return view(user.tid);
  });
}
