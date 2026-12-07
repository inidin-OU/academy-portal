import type { FastifyInstance } from "fastify";
import type { PlatformKms } from "../../crypto/kms.js";
import type { Sql } from "../../db/client.js";
import { registerAddress } from "./classroom/address.js";
import { registerBoards } from "./classroom/boards.js";
import { registerCanvases } from "./classroom/canvases.js";
import { registerDates } from "./classroom/dates.js";
import { registerGroups } from "./classroom/groups.js";
import { registerKitExport } from "./classroom/kit-export.js";
import { registerCourseMaterial, registerKits } from "./classroom/kits.js";
import { registerKitPackages, registerProjectKit } from "./classroom/project-kit.js";
import { classroomContext } from "./classroom/shared.js";

/**
 * The class room's own parts (ADR 0084, 0086): groups for a project, dates, the organisation's
 * material kits with their bill of materials, each participant's package, and the postal address
 * in a learner's profile that the trainers of their class read to send a kit.
 * The route groups live in classroom/; this file builds their shared context once and registers them in order.
 */
export { CSV_HEADERS, ExportQuery, csvCell } from "./classroom/kit-export.js";
export { loadKitVersion, packingList, selfSourced } from "./classroom/kit-versions.js";

export async function creativeClassroomRoutes(app: FastifyInstance, { sql, kms }: { sql: Sql; kms: PlatformKms }) {
  const ctx = classroomContext(app, { sql, kms });
  registerGroups(app, ctx);
  registerCanvases(app, ctx);
  registerBoards(app, ctx);
  registerDates(app, ctx);
  registerProjectKit(app, ctx);
  registerKitPackages(app, ctx);
  registerKitExport(app, ctx);
  registerKits(app, ctx);
  registerCourseMaterial(app, ctx);
  registerAddress(app, ctx);
}
