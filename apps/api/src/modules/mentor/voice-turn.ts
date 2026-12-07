/**
 * The conversation mode's voice for one answer (ADR 0202): the companion's voice in the person's
 * own voice and language, sentence by sentence, while minutes are left and the person hasn't
 * talked over it; the text goes on when the voice stops. As a conversation partner (ADR 0204) each
 * sentence is read by a voice of its own language: what is in the practice language by a voice of
 * that language (not the person's own, as read-aloud does for a text in another language), the
 * explanations in their language by their own voice (ADR 0212).
 */
import type { MentorStreamEvent } from "@academy/contracts";
import { recordAudio } from "../../ai/audio.js";
import type { Claims } from "../../auth/plugin.js";
import { sayName } from "../../mascot/mascot.js";
import { minutesLeft, spendVoice, SPOKEN_CHARS_PER_SECOND, voiceMinutes } from "../voice/minutes.js";
import { markQuoted, pieceLanguage, SentenceVoice } from "../voice/sentences.js";
import type { MentorContext } from "./context.js";

export interface VoiceTurn {
  user: Claims;
  conversationId: string;
  platform: boolean;
  who: { language: string; account: string | null };
  /** The practice language of a partner or a language question, or null. */
  practice: string | null;
  send: (e: MentorStreamEvent) => void;
  signal: AbortSignal;
  persona?: { name: string; spokenName: string } | null;
}

/** The languages the answer's sentences are read in: the practice language first, then the person's own. */
const languagesOf = (practice: string | null, own: string) =>
  practice && practice.slice(0, 2) !== own.slice(0, 2) ? [practice, own] : [practice ?? own];

/** The partner's marks say the language (ADR 0219); without marks, the words tell. */
const sentenceLanguage = (text: string, marked: string | null | undefined, own: string, languages: string[]) =>
  marked ? marked : marked === "" ? own : languages.length > 1 ? pieceLanguage(text, languages) : languages[0]!;

export async function voiceFor(c: MentorContext, v: VoiceTurn) {
  const { sql, redis } = c;
  const { user, platform, who, send, signal } = v;
  const persona = v.persona ?? null;
  const stopKey = `mentor:voice-stop:${v.conversationId}`;
  await redis.del(stopKey);
  const started = Date.now();
  const speaker = await c.router.speaker(platform ? null : user.tid, "speech.companion", (served) =>
    recordAudio(sql, {
      tenantId: user.tid,
      userId: user.sub,
      feature: "voice_spoken",
      purpose: "speech.companion",
      platform,
      served,
      latencyMs: Date.now() - started,
    }),
  );
  if (!speaker) {
    send({ type: "voice_off", reason: "no_voice" });
    return null;
  }
  const choices = await c.voiceChoices(user, who.account);
  const languages = languagesOf(v.practice, who.language);
  let first = true;
  return new SentenceVoice({
    speak: (text, marked) => {
      const language = sentenceLanguage(text, marked, who.language, languages);
      // The voice says the mascot's name as it is spoken (ADR 0368).
      const said = sayName(text, persona);
      return speaker.speak(
        said,
        language.slice(0, 2) === who.language.slice(0, 2) ? { language, choices } : { language },
      );
    },
    play: (seq, spoken, upTo) => {
      if (first) {
        first = false;
        c.log.info({ voiceTurn: { firstAudioMs: Date.now() - started } }, "conversation mode: first sentence spoken");
      }
      send({ type: "audio", seq, contentType: spoken.contentType, data: spoken.audio.toString("base64"), upTo });
    },
    goOn: async () => {
      if (signal.aborted || (await redis.get(stopKey))) return "stopped";
      return minutesLeft(await voiceMinutes(sql, redis, user, platform)) ? "yes" : "minutes";
    },
    spoken: async (chars) => {
      await spendVoice(sql, redis, await voiceMinutes(sql, redis, user, platform), chars / SPOKEN_CHARS_PER_SECOND);
    },
    off: (reason) => send({ type: "voice_off", reason }),
    // A quoted phrase in the practice language the partner didn't mark still gets its pronunciation.
    ...(languages.length > 1 ? { mark: (raw: string) => markQuoted(raw, languages[0]!, who.language) } : {}),
  });
}
