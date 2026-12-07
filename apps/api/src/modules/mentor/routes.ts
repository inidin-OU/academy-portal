/**
 * The AI learning companion's routes (ADR 0138 and after): its conversations, one turn with its
 * streamed answer, live and spoken conversations, reading aloud, practice from weak spots, and the
 * companion's memory, courses, language trainer, career and orders. Each part registers in its own
 * file, in the order the routes always had; the shared context is built once (context.ts).
 */
import type { FastifyInstance } from "fastify";
import { languageTrainerRoutes } from "../language/trainer.js";
import { companionCareerRoutes } from "./career.js";
import { openMentor, type MentorDeps } from "./context.js";
import { conversationRoutes, messageFeedbackRoutes } from "./conversation-routes.js";
import { companionCourseRoutes } from "./courses.js";
import * as drafts from "./draft-sender.js";
import { liveConversationRoutes } from "./live-routes.js";
import { companionMemoryRoutes } from "./memory.js";
import { messageTurnRoutes } from "./message-turn.js";
import { toMessage } from "./messages.js";
import { companionOrderRoutes } from "./orders.js";
import { practiceRoutes } from "./practice-routes.js";
import { readAloudRoutes } from "./read-aloud-routes.js";

export async function mentorRoutes(app: FastifyInstance, deps: MentorDeps) {
  const c = openMentor(app, deps);
  const { sql, redis, gateway, personKeys } = c;
  conversationRoutes(app, c);
  liveConversationRoutes(app, c);
  messageTurnRoutes(app, c);
  messageFeedbackRoutes(app, c);
  await drafts.draftSenderRoutes(app, { sql, personKeys, guard: c.companion, open: c.openMessage, view: toMessage });
  await companionMemoryRoutes(app, { sql, personKeys });
  await companionCourseRoutes(app, { sql, redis, gateway, personKeys, commons: deps.commons });
  await languageTrainerRoutes(app, { sql, redis, gateway, personKeys });
  await companionCareerRoutes(app, { sql, personKeys });
  await companionOrderRoutes(app, { sql, personKeys, kms: deps.kms, config: deps.config });
  readAloudRoutes(app, c);
  practiceRoutes(app, c);
}
