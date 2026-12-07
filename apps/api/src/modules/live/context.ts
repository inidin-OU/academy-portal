import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import type { Sql } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Mailer } from "../../mail/mailer.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { RtcTargets } from "../../realtime/rtc-targets.js";
import type { ObjectStore } from "../../storage/store.js";
import { SessionRooms } from "./media-server.js";

/** What app.ts hands the live routes. */
export interface LiveDeps {
  sql: Sql;
  hub: RealtimeHub;
  store: ObjectStore;
  config: Config;
  keyring: Keyring;
  mailer: Mailer;
  /** The organisation's speech recognition (its own, else the platform's): whether captions can be turned on. */
  speech: { forTenant(tenantId: string, purpose?: "transcription.live"): Promise<unknown | null> };
  /** The console's RTC targets (ADR 0477): which media server each session is on. */
  rtc: RtcTargets;
}

/**
 * Everything the live routes and their rules share: the services, the route options for a signed-in
 * person, and the media server of each session with its best-effort calls.
 */
export interface LiveContext extends LiveDeps {
  log: FastifyBaseLogger;
  /** The options of a route for anyone signed in. */
  authed: { preHandler: FastifyInstance["authenticate"][] };
  /** The media server of each session, the console's target it is pinned to (ADR 0477). */
  rooms: SessionRooms;
  media: SessionRooms["media"];
  onMediaServer: SessionRooms["onMediaServer"];
  syncGrants: SessionRooms["syncGrants"];
  closeRooms: SessionRooms["closeRooms"];
}

/** Takes request bodies as they stream in: recordings (`video/*`) and session files (raw bytes). */
export function streamBodies(app: FastifyInstance) {
  app.addContentTypeParser(
    /^video\//,
    (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
  );
  // Session files come as raw bytes; their name (and so their type) in a header.
  app.addContentTypeParser(
    "application/octet-stream",
    (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
  );
}

/** Builds the shared context of the live routes once. */
export function openLive(app: FastifyInstance, deps: LiveDeps): LiveContext {
  // Only these services: app.register hands every service of the app.
  const { sql, hub, store, config, keyring, mailer, speech, rtc } = deps;
  const authed = { preHandler: [app.authenticate] };
  // The media server of each session, the console's target it is pinned to (ADR 0477); every call is best effort.
  const rooms = new SessionRooms({ sql, config, rtc, log: app.log });
  const { media, onMediaServer, syncGrants, closeRooms } = rooms;
  return {
    sql,
    hub,
    store,
    config,
    keyring,
    mailer,
    speech,
    rtc,
    log: app.log,
    authed,
    rooms,
    media,
    onMediaServer,
    syncGrants,
    closeRooms,
  };
}
