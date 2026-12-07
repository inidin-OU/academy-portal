/** Opens relayed avatar sessions for tutors and presentations, and closes their rooms and records usage. */
import type { Redis } from "ioredis";
import { aiVendorOffers, type LiveAvatarSessionView, type LiveBlock } from "@academy/contracts";
import { RELAY_SAMPLE_RATE } from "@academy/relay-protocol";
import type { Claims } from "../auth/plugin.js";
import { admitPlatformAi } from "../auth/premium.js";
import { recordAudio } from "../ai/audio.js";
import type { ChainLink } from "../ai/connections.js";
import type { AiGateway } from "../ai/gateway.js";
import { mintVoiceAgent, type RealtimeSecret } from "../ai/realtime.js";
import type { AiRouter } from "../ai/resolver.js";
import type { Config } from "../config.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { ProviderError, providerFailure } from "../integrations/http.js";
import type { LiveAvatar } from "../integrations/liveavatar.js";
import { learnerAi } from "../modules/mentor/access.js";
import { liveBlock, requireLiveApproval } from "../policy/live-providers.js";
import { avatarRoom, avatarRoomTokens, LiveKitRooms } from "../realtime/livekit.js";
import {
  credentialFits,
  credentialTooLarge,
  openRelaySession,
  relayAvailable,
  relaySetUp,
  relayUnavailable,
} from "./sessions.js";

/**
 * What a live avatar's credential holds beyond its opening and scripts, at most: OpenAI's endpoint and
 * client secret, LiveAvatar's session id and token (the node takes a token of up to 8,000 characters).
 */
const SECRETS_BYTES = 16_384;

/**
 * Live avatars through our servers (ADR 0335): the live tutor of a course and the presenter of a
 * presentation. The browser talks only to us:
 *
 * - it watches the avatar in **our** LiveKit room (a room per session, a token to watch and listen
 *   only), where LiveAvatar's server publishes the avatar with a token we made (publish only, this
 *   room only): LiveAvatar runs in LITE mode, so it renders the avatar and nothing else;
 * - it sends its microphone to one of **our** relay nodes, which holds the conversation with OpenAI
 *   Realtime (the tutor's or presenter's instructions, set here) and feeds its voice to the avatar.
 *
 * LiveAvatar never hears the person and never sees their address; OpenAI hears them through our node,
 * under the same approval as a live conversation (ADR 0311). The node holds only short-lived,
 * per-session secrets: OpenAI's client secret and LiveAvatar's session token, never a key.
 */

export interface AvatarDeps {
  sql: Sql;
  config: Config;
  router: AiRouter;
  gateway: AiGateway;
  redis: Redis;
}

/** Whose AI speaks: the platform's for its own learners, else the organisation's (ADR 0109). */
async function voiceOwner(sql: Sql, user: Claims) {
  const ai = await learnerAi(sql, user);
  return { ...ai, owner: ai.platform ? null : user.tid };
}

/** The speech-to-speech models set up for the owner, in their order. */
async function voiceLinks(deps: AvatarDeps, owner: string | null): Promise<ChainLink[]> {
  return (await deps.router.audioLinks(owner, "voice.agent")).filter((l) => aiVendorOffers(l.vendor, "voice"));
}

/**
 * Whether a live avatar can run for this person now, LiveAvatar's own approval aside: our media
 * server and a relay node are there, the AI is on for them with a speech-to-speech model, and whose
 * AI it is approved OpenAI Realtime for live use (else `blocked` says so). `platformMissing`: the
 * platform hasn't set up the media server or any relay node, so the portal says so (PlatformNotSetUp).
 */
export async function avatarReadiness(
  deps: AvatarDeps,
  user: Claims,
): Promise<{ ready: boolean; blocked: LiveBlock | null; platformMissing?: boolean }> {
  if (!(await liveMediaSetUp(deps))) return { ready: false, blocked: null, platformMissing: true };
  const ai = await voiceOwner(deps.sql, user);
  if (!ai.allowed || !(await voiceLinks(deps, ai.owner)).length) return { ready: false, blocked: null };
  const blocked = await liveBlock(deps.sql, user, ai.owner, "openai", "live_conversation");
  if (blocked) return { ready: false, blocked };
  return { ready: await relayAvailable(deps.sql), blocked: null };
}

/** The platform's part of a live avatar is set up: our media server and at least one relay node (ADR 0335). */
export const liveMediaSetUp = async (deps: Pick<AvatarDeps, "sql" | "config">) =>
  Boolean(deps.config.livekit) && (await relaySetUp(deps.sql));

/** Session settings and the approved avatar and voice material passed to the relay. */
export interface AvatarStart {
  user: Claims;
  client: LiveAvatar;
  /** Our id of the session (live_tutor_sessions, presentation_presenter_sessions): its room is named after it. */
  sessionId: string;
  avatarId: string;
  language: string;
  maxSeconds: number;
  /** The tutor's or presenter's instructions, with its material. */
  instructions: string;
  /** Its first words: that an AI speaks (ADR 0321). */
  opening: string;
  /** The presenter's scripts by slide (frame id). */
  scripts?: Record<string, string>;
  /** Previous tutor sessions whose tickets are exchanged in the same transaction. */
  replacing?: { tx: Tx; refs: string[] };
}

const avatarFailure = (err: unknown): never => {
  if (err instanceof ProviderError && err.unauthorized)
    throw new HttpError(409, "integration_key_invalid", "LiveAvatar no longer accepts the saved key");
  if (err instanceof ProviderError) throw new HttpError(502, "integration_provider", `LiveAvatar: ${err.message}`);
  throw err;
};

/**
 * Starts a live avatar's session after the mode's own gates (the learner rules, LiveAvatar's approval,
 * the likeness consent, the minutes): the voice's gates, OpenAI's client secret with the
 * instructions, the room's tokens, LiveAvatar's LITE session with our room, and the relay's ticket.
 * Returns what the browser gets: our room and our node, no provider token or address.
 */
export async function startAvatar(
  deps: AvatarDeps,
  s: AvatarStart,
): Promise<{ externalId: string; view: Omit<LiveAvatarSessionView, "id"> }> {
  const { sql, config } = deps;
  const { user } = s;
  const lk = config.livekit;
  if (!lk)
    throw new HttpError(409, "live_media_unavailable", "live avatars need the media server of this installation");
  const ai = await voiceOwner(sql, user);
  if (!ai.allowed) throw new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on the AI for you");
  const links = await voiceLinks(deps, ai.owner);
  if (!links.length) throw new HttpError(409, "agent_not_connected", "no speech-to-speech model is set up for you");
  // Whose AI it is approved OpenAI Realtime for live use (ADR 0311): it hears the person, through our relay.
  await requireLiveApproval(sql, user, ai.owner, "openai", "live_conversation");
  if (!(await relayAvailable(sql))) throw relayUnavailable();
  // The opening and the scripts go sealed into the relay's row: one that wouldn't fit is refused before
  // any provider session is made (ADR 0358). The session's own secrets come on top, at most SECRETS_BYTES.
  const known = Buffer.byteLength(
    JSON.stringify({ avatar: { api: config.aiVideo.liveAvatarUrl, opening: s.opening, scripts: s.scripts ?? {} } }),
  );
  if (!credentialFits(known + SECRETS_BYTES)) throw credentialTooLarge();
  await deps.gateway.admit(user.tid, user.sub, "learning");
  if (ai.platform && user.acc) await admitPlatformAi(sql, deps.redis, user.acc);

  let secret: RealtimeSecret | null = null;
  let failure: unknown = null;
  for (const link of links) {
    try {
      secret = await mintVoiceAgent(link, {
        instructions: s.instructions,
        voice: link.voice,
        language: s.language,
        seconds: s.maxSeconds,
      });
      break;
    } catch (err) {
      failure = err;
    }
  }
  if (!secret) throw providerFailure(failure);

  const room = avatarRoom(user.tid, s.sessionId);
  // A little beyond the session: the avatar joins after the node started it.
  const tokens = avatarRoomTokens(lk, room, { identity: user.sub, name: "viewer" }, s.maxSeconds + 180);
  const token = await s.client
    .liteSessionToken({
      avatarId: s.avatarId,
      maxSeconds: s.maxSeconds,
      livekit: { url: lk.url, room, token: tokens.avatar },
    })
    .catch(avatarFailure);
  const { sessionId: _relayed, ...relay } = await openRelaySession(sql, {
    user,
    provider: "liveavatar",
    // Ending the tutor's or presenter's session stops this one on the node (ADR 0358).
    ref: s.sessionId,
    replacing: s.replacing,
    credential: {
      url: secret.url,
      secret: secret.value,
      avatar: {
        api: config.aiVideo.liveAvatarUrl,
        sessionId: token.session_id,
        sessionToken: token.session_token,
        opening: s.opening,
        ...(s.scripts ? { scripts: s.scripts } : {}),
      },
    },
    maxSeconds: s.maxSeconds,
    region: config.cell.region,
  });
  return {
    externalId: token.session_id,
    view: {
      maxSeconds: s.maxSeconds,
      media: { url: lk.url, token: tokens.viewer },
      relay: { ...relay, sampleRate: RELAY_SAMPLE_RATE.liveavatar },
    },
  };
}

/**
 * After a live avatar's session: its room closes (the avatar and the viewer leave it), and what the
 * voice used is recorded like any live conversation (seconds and cost, nothing said).
 */
export async function endAvatar(
  deps: AvatarDeps,
  user: Claims,
  input: { sessionId: string; seconds: number; feature: "live_tutor" | "presenter" },
  log: { warn(o: object, m: string): void },
) {
  const lk = deps.config.livekit;
  if (lk)
    await new LiveKitRooms(lk)
      .closeRoom(avatarRoom(user.tid, input.sessionId))
      .catch((err: unknown) => log.warn({ err }, "live avatar room not closed"));
  if (user.kind === "account" || input.seconds <= 0) return;
  const ai = await voiceOwner(deps.sql, user);
  const link = (await voiceLinks(deps, ai.owner))[0];
  if (!link) return;
  await recordAudio(deps.sql, {
    tenantId: user.tid,
    userId: user.sub,
    feature: input.feature,
    purpose: "voice.agent",
    platform: ai.platform,
    served: {
      modelId: link.modelId,
      connectionId: link.connectionId,
      inputPrice: link.inputPrice,
      outputPrice: link.outputPrice,
      model: link.model,
      vendor: link.vendor,
      costEur: link.inputPrice === null ? null : (input.seconds / 60) * link.inputPrice,
      seconds: input.seconds,
    },
  });
}
