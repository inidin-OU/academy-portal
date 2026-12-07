/**
 * The topic kit routes of an organisation's course area: the parts under routes/, registered in this order on one
 * app and sharing one context built per registration.
 */
import type { FastifyInstance } from "fastify";
import { kitContext, type KitRouteDeps, type KitRouteScope, type KitRouteSide } from "./routes/context.js";
import { registerKitBlocks, registerKitTopics } from "./routes/topics.js";
import { registerKitCompositions, registerKitTemplates } from "./routes/templates.js";
import { registerKitFactory, registerKitPlanning } from "./routes/factory.js";
import { registerKitSources, registerKitTranslationsAndCourse } from "./routes/sources.js";

/**
 * The topic kits of an organisation's course area (ADR 0179, 0245): its trainers build topics, their
 * competency graph, blocks, module templates and project templates; reviewers approve versions and
 * templates (only with every check made on the text as it is) and block a version for a critical
 * mistake. Every change in the organisation's log. A person's own projects are never listed here.
 */
export async function kitRoutes(app: FastifyInstance, deps: KitRouteDeps, side: KitRouteSide, scope: KitRouteScope) {
  const ctx = kitContext(deps, side, scope);
  registerKitTopics(app, ctx);
  registerKitBlocks(app, ctx);
  registerKitTemplates(app, ctx);
  registerKitCompositions(app, ctx);
  registerKitFactory(app, ctx);
  registerKitPlanning(app, ctx);
  registerKitSources(app, ctx);
  registerKitTranslationsAndCourse(app, ctx);
}
