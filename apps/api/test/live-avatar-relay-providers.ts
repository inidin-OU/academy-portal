/** Local HTTP fixtures for the live tutor and presenter relay tests. */
import { createServer, type IncomingMessage, type Server } from "node:http";

/** Requests recorded by the local relay providers. */
export const seen: { method: string; url: string; headers: IncomingMessage["headers"]; body: string }[] = [];

/** OpenAI, LiveAvatar and our LiveKit's room service, faked on one server (distinct paths). */
export function relayProviders(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const url = req.url ?? "";
      seen.push({ method: req.method!, url, headers: req.headers, body });
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      // OpenAI (and the compatible chat model).
      if (url.endsWith("/models")) return json({ data: [{ id: "gpt-realtime-mini" }, { id: "fake-chat" }] });
      if (url.endsWith("/realtime/client_secrets"))
        return json({ value: "ek_avatar_secret", expires_at: Math.floor(Date.now() / 1000) + 600 });
      if (url.startsWith("/twirp/livekit.RoomService/")) return json({});
      // LiveAvatar.
      if (url.startsWith("/v1/") && !url.startsWith("/v1/chat")) {
        if (req.headers["x-api-key"] !== "la_good_key_123456")
          return json({ code: 401, message: "Invalid API key" }, 401);
        const wrap = (data: unknown) => json({ code: 100, data, message: "ok" });
        if (url.startsWith("/v1/avatars/public"))
          return wrap({
            count: 1,
            next: null,
            results: [{ id: "la-avatar-1", name: "Wayne", status: "ACTIVE", preview_url: null }],
          });
        if (url.startsWith("/v1/avatars?"))
          return wrap({ count: 1, next: null, results: [{ id: "la-twin", name: "Mein Zwilling", status: "ACTIVE" }] });
        if (url.startsWith("/v1/voices")) return wrap({ count: 0, next: null, results: [] });
        if (url === "/v1/sessions/token")
          return wrap({ session_id: `la-session-${seen.length}`, session_token: "la-session-token" });
        if (url === "/v1/sessions/stop") return wrap(null);
        if (url.startsWith("/v1/contexts/")) return wrap(null);
      }
      json({ choices: [{ message: { content: "pong" } }] });
    });
  });
}

/** How many calls reached the provider path. */
export const count = (path: string) => seen.filter((r) => r.url.endsWith(path)).length;
/** The most recent request body at that path. */
export const last = (path: string) => JSON.parse(seen.filter((r) => r.url.endsWith(path)).at(-1)!.body);
