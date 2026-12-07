import type { FastifyInstance } from "fastify";
import { breakoutRoutes, roomBoardRoutes } from "./breakout-routes.js";
import { chatRoutes, fileRoutes } from "./chat-routes.js";
import { openLive, streamBodies, type LiveDeps } from "./context.js";
import { moderationRoutes } from "./moderation-routes.js";
import { notesRoutes } from "./notes-routes.js";
import { pollRoutes } from "./poll-routes.js";
import { materialRoutes, presentingRoutes, stageRoutes } from "./presenting-routes.js";
import { answerRoutes, questionRoutes } from "./question-routes.js";
import { recordingRoutes, recordingSettingsRoutes } from "./recording-routes.js";
import { roomRoutes } from "./room-routes.js";
import { registrationRoutes, sessionRoutes } from "./session-routes.js";

/**
 * Live sessions: planning and registering, the room with its media server, the stage, moderation,
 * breakout rooms, polls, Q&A, chat and files, one's own notes, and recording. The parts register
 * their routes in this order.
 */
export async function liveRoutes(app: FastifyInstance, deps: LiveDeps) {
  streamBodies(app);
  const c = openLive(app, deps);
  sessionRoutes(app, c);
  registrationRoutes(app, c);
  roomRoutes(app, c);
  stageRoutes(app, c);
  materialRoutes(app, c);
  presentingRoutes(app, c);
  moderationRoutes(app, c);
  breakoutRoutes(app, c);
  roomBoardRoutes(app, c);
  pollRoutes(app, c);
  questionRoutes(app, c);
  answerRoutes(app, c);
  chatRoutes(app, c);
  fileRoutes(app, c);
  notesRoutes(app, c);
  recordingSettingsRoutes(app, c);
  recordingRoutes(app, c);
}
