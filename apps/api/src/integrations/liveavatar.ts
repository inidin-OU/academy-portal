import { providerCall, type Call } from "./http.js";

/**
 * HeyGen LiveAvatar (api.liveavatar.com): real-time talking avatars. Since ADR 0335 in LITE mode only:
 * LiveAvatar renders the avatar into our own LiveKit room, with the voice our relay node sends it; it
 * hears nobody and gets no course material. The browser never talks to LiveAvatar. Answers are
 * `{ code, data, message }`.
 */
export class LiveAvatar {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private async call<T>(path: string, call: Call = {}): Promise<T> {
    const json = await providerCall<{ data?: T } & T>(
      "LiveAvatar",
      `${this.baseUrl}${path}`,
      { "x-api-key": this.apiKey },
      call,
    );
    return (json && typeof json === "object" && "data" in json && json.data !== undefined ? json.data : json) as T;
  }

  /** Checks the key. */
  check() {
    return this.call<unknown>("/v1/avatars/public?page=1&page_size=1");
  }

  /** Public avatars (`{ count, next, results }`). */
  avatars(page = 1) {
    return this.call<{ count?: number; next?: string | null; results?: Record<string, unknown>[] }>(
      `/v1/avatars/public?page=${page}&page_size=100`,
    );
  }

  /** The account's own avatars. */
  ownAvatars(page = 1) {
    return this.call<{ count?: number; next?: string | null; results?: Record<string, unknown>[] }>(
      `/v1/avatars?page=${page}&page_size=100`,
    );
  }

  voices(page = 1) {
    return this.call<{ count?: number; next?: string | null; results?: Record<string, unknown>[] }>(
      `/v1/voices?page=${page}&page_size=100`,
    );
  }

  credits() {
    return this.call<unknown>("/v1/users/credits");
  }

  /** A context the earlier FULL mode made (course material, slides): deleted, no longer made (ADR 0335). */
  deleteContext(id: string) {
    return this.call<unknown>(`/v1/contexts/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /**
   * A LITE-mode session for one person (ADR 0335): LiveAvatar renders the avatar only. Its picture
   * and voice go into **our** LiveKit room (`livekit`: our server's address, the room, and a token
   * that may only publish there); its voice is the one our relay node sends it. The token returned
   * goes sealed to the relay node, never to the browser.
   */
  liteSessionToken(body: {
    avatarId: string;
    maxSeconds: number;
    livekit: { url: string; room: string; token: string };
  }) {
    return this.call<{ session_id: string; session_token: string }>("/v1/sessions/token", {
      body: {
        mode: "LITE",
        avatar_id: body.avatarId,
        max_session_duration: body.maxSeconds,
        video_settings: { quality: "high", encoding: "H264" },
        livekit_config: {
          livekit_url: body.livekit.url,
          livekit_room: body.livekit.room,
          livekit_client_token: body.livekit.token,
        },
      },
    });
  }

  stopSession(sessionId: string) {
    return this.call<unknown>("/v1/sessions/stop", { body: { session_id: sessionId, reason: "USER_CLOSED" } });
  }
}
