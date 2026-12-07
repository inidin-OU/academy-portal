import type { FastifyInstance, RouteOptions } from "fastify";

/** A route as registered: its method, its path with the parameters' names, and whether it is a WebSocket. */
export interface RegisteredRoute {
  method: string;
  url: string;
  websocket: boolean;
  /** Whether it is a media route (`app.signedInMedia`): its path must be one the media cookie goes to, or need a token (test/media-sessions.test.ts). */
  media: boolean;
}

/**
 * Every route of the API as it is registered (ADR 0337): the guard test answers each of them without
 * a session and holds the API to "everything signed in" (`test/signed-in-only.test.ts`).
 */
export const registeredRoutes: RegisteredRoute[] = [];

/** Installed before the routes are registered. */
export function recordRoutes(app: FastifyInstance) {
  app.addHook("onRoute", (route: RouteOptions & { websocket?: boolean }) => {
    const media =
      app.hasDecorator("signedInMedia") && [route.preHandler ?? []].flat().includes(app.signedInMedia as never);
    for (const method of [route.method].flat()) {
      const m = String(method).toUpperCase();
      if (m === "HEAD" || m === "OPTIONS") continue;
      if (!registeredRoutes.some((r) => r.method === m && r.url === route.url))
        registeredRoutes.push({ method: m, url: route.url, websocket: !!route.websocket, media });
    }
  });
}
