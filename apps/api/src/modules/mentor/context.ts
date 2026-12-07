/**
 * Everything the companion's routes share (modules/mentor/*-routes.ts): the services, the route options,
 * the person's vault for their conversations (ADR 0138) and where a conversation's material is read
 * (ADR 0352), and who listens to the voice.
 */
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { LearnerContext } from "../../ai/prompts.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { AiRouter } from "../../ai/resolver.js";
import { agentLanguage } from "../../ai/speech-languages.js";
import { SPOKEN_NOTICE_SECONDS } from "../../ai/spoken-notice.js";
import type { Claims } from "../../auth/plugin.js";
import type { CommonsStore } from "../../commons/store.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import type { EmbeddingsResolver } from "../../integrations/embeddings.js";
import type { LiveNamesDeps } from "../../knowledge/live-names.js";
import type { VectorStore } from "../../knowledge/vectors.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { MentorConversation, MentorScope, PlanElement } from "@academy/contracts";
import { listenerOf as voiceListener, voiceChoices as listenerVoices } from "../voice/listener.js";
import { requireCompanion, requirePractice } from "./access.js";
import type { SealedRefs } from "./history-access.js";
import type { MessageRow } from "./messages.js";

/** What app.ts hands the companion's routes. */
export interface MentorDeps {
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  hub: RealtimeHub;
  keyring: Keyring;
  personKeys: PersonKeyring;
  commons: CommonsStore;
  kms: PlatformKms;
  config: Config;
  vectors: VectorStore;
  embeddings: EmbeddingsResolver;
  router: AiRouter;
  /** Reading the names of documents searched only live (ADR 0495); without it they stay removed. */
  live?: LiveNamesDeps;
}

// Conversations are among the most personal data the platform holds (ADR 0138): sealed under the
// person's own key, and only the person's own sessions see the rows.
/** The vault field of a message's text. */
export const F_TEXT = "mentor_messages.text";
/** The vault field of a message's content as sent to the AI. */
export const F_CONTENT = "mentor_messages.api_content";
/** The vault field of a conversation's title. */
export const F_TITLE = "mentor_conversations.title";
/** The vault field of a message's references to material. */
export const F_REFS = "mentor_messages.sealed_refs";
/** The vault field of a message's interface elements. */
export const F_UI = "mentor_messages.ui";

type Conversation = {
  id: string;
  scope: MentorScope;
  courseId: string | null;
  title: string;
  createdAt: Date;
};

/** A conversation row as the API returns it. */
export const toConversation = (c: Conversation): MentorConversation => ({
  id: c.id,
  scope: c.scope,
  courseId: c.courseId,
  title: c.title,
  createdAt: c.createdAt.toISOString(),
});

/** The person's own conversation, or 404. */
export async function ownConversation(tx: Tx, user: Claims, id: string) {
  const [c] = await tx<(Conversation & { contextTenantId: string | null })[]>`
    select id, scope, course_id, context_tenant_id, title, created_at from mentor_conversations where id = ${id} and user_id = ${user.sub}
  `;
  if (!c) throw notFound("conversation");
  return c;
}

/** A conversation bound to an organisation's material can only be continued in that organisation. */
export function requireConversationContext(contextTenantId: string | null, tenantId: string): void {
  if (contextTenantId && contextTenantId !== tenantId)
    throw new HttpError(
      409,
      "conversation_elsewhere",
      "this conversation is about an organisation's course or knowledge; continue it there",
    );
}

/** The learner's own profile (level, interests, background), if they filled it in. */
export async function learnerProfile(tx: Tx, userId: string): Promise<LearnerContext | undefined> {
  const [p] = await tx<
    LearnerContext[]
  >`select level, interests, background from learner_profiles where user_id = ${userId}`;
  return p;
}

/** Builds what the companion's routes share once. */
export function openMentor(app: FastifyInstance, deps: MentorDeps) {
  const { sql, redis, gateway, personKeys } = deps;
  /**
   * Whether this voice turn or session opens a spoken conversation (ADR 0321): true once, then not
   * again while the conversation goes on by voice (each turn keeps it going).
   */
  const spokenNoticeDue = async (userId: string, conversationId: string): Promise<boolean> => {
    const key = `voice-notice:${userId}:${conversationId}`;
    if ((await redis.set(key, "1", "EX", SPOKEN_NOTICE_SECONDS, "NX")) === "OK") return true;
    await redis.expire(key, SPOKEN_NOTICE_SECONDS);
    return false;
  };
  // Only for those the organisation offers AI to (staff always): see access.ts. The companion's
  // conversations run on the platform's AI, practice questions on the organisation's model (ADR 0018).
  const companion = { preHandler: [app.authenticateCompanion, requireCompanion(sql, gateway.llm, gateway.platform)] };
  const practising = { preHandler: [app.authenticate, requirePractice(sql, gateway.llm, gateway.platform)] };
  const openMessage = async (tx: Tx, user: Claims, m: MessageRow): Promise<MessageRow> => ({
    ...m,
    ...(m.sealedRefs
      ? await personKeys.openJson<SealedRefs>(tx, { tenantId: user.tid, userId: user.sub, field: F_REFS }, m.sealedRefs)
      : {}),
    text: await personKeys.decrypt(tx, { tenantId: user.tid, userId: user.sub, field: F_TEXT }, m.text),
    apiContent: await personKeys.openJson(tx, { tenantId: user.tid, userId: user.sub, field: F_CONTENT }, m.apiContent),
    ui: m.ui
      ? await personKeys.openJson<PlanElement>(tx, { tenantId: user.tid, userId: user.sub, field: F_UI }, m.ui)
      : null,
  });
  const openTitle = (tx: Tx, user: Claims, title: string) =>
    personKeys.decryptOr(tx, { tenantId: user.tid, userId: user.sub, field: F_TITLE }, title, "Encrypted conversation");
  /** A transaction acting as the person: the companion's rows show to no one else (ADR 0138). */
  const asPerson = <T>(user: Claims, fn: (tx: Tx) => Promise<T>) =>
    withTenant(sql, { tenantId: user.tid, userId: user.sub }, fn);
  /**
   * Where the conversation's course material is read (ADR 0352): a free learner's session in an
   * organisation (`req.companionAt`) reads that organisation's courses and knowledge, as that
   * membership, while the companion's own rows stay in their one vault on the platform. Everyone
   * else reads where they are.
   */
  const materialOf = (req: { user: Claims; companionAt: Claims | null }) => req.companionAt ?? req.user;
  const inMaterial = <T>(at: Claims, fn: (tx: Tx) => Promise<T>) =>
    withTenant(sql, { tenantId: at.tid, userId: at.sub }, fn);
  /**
   * Who listens, for the voice (ADR 0118): whose AI reads to them, where their own choice is kept, and
   * the language the assistants speak with them: their portal language when a provider here reads
   * it, else English (ADR 0238).
   */
  const listenerOf = async (user: Claims, browser?: string | string[]) => {
    const who = await voiceListener(sql, user, browser);
    const links = who.allowed ? await deps.router.audioLinks(who.platform ? null : user.tid, "speech.companion") : [];
    return { ...who, ...(await agentLanguage(links, who.language)) };
  };
  const voiceChoices = (user: Claims, account: string | null) => listenerVoices(sql, user, account);
  return {
    ...deps,
    log: app.log as FastifyBaseLogger,
    companion,
    practising,
    spokenNoticeDue,
    openMessage,
    openTitle,
    asPerson,
    materialOf,
    inMaterial,
    listenerOf,
    voiceChoices,
  };
}

/** What the companion's route parts share. */
export type MentorContext = ReturnType<typeof openMentor>;
