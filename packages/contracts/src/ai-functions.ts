// The AI functions an organisation can switch and the information about them: their services, purpose and data.
import { z } from "zod";
import type { AiPurpose, AiVendor } from "./ai-connections";

/**
 * The AI functions an organisation switches off one by one (ADR 0291): those that assess people.
 * placement: the language trainer's placement conversation and the companion's placement for a
 * learning wish; evidence: what the language trainer notes a person showed in a practice session
 * (it can raise their level); language_feedback: feedback on speaking tasks, on pronunciation and
 * after a language conversation. Placement and language feedback are on until the organisation
 * switches them off; learning evidence is off until it confirms that purpose, legal basis and risk
 * classification are documented (ADR 0301). Off, the server refuses it (403 ai_function_off) and
 * the portal hides it.
 */
export const aiFunctionKeys = ["placement", "evidence", "language_feedback"] as const;
export const AiFunctionKey = z.enum(aiFunctionKeys);
export type AiFunctionKey = z.infer<typeof AiFunctionKey>;

/**
 * The administrator's confirmation, when switching learning evidence on, that the organisation
 * documented its purpose, legal basis and risk classification (ADR 0301), with where.
 */
export interface EvidenceDocumentation {
  at: string;
  byName: string | null;
  note: string;
}

/** The organisation's switches (GET /v1/admin/ai-functions). */
export interface OrgAiFunctionsView {
  functions: Record<AiFunctionKey, boolean>;
  /** The latest confirmation for learning evidence; null when it was never switched on with one. */
  evidenceDocumentation: EvidenceDocumentation | null;
}

/** Bounds of the note that says where purpose, legal basis and risk classification are documented. */
export const EVIDENCE_NOTE_MIN = 10;
export const EVIDENCE_NOTE_MAX = 1000;

/**
 * Switches given are set; the others stay as they are. Switching learning evidence on needs
 * `evidenceDocumented` (ADR 0301): it is off for every organisation until then.
 */
export const SaveOrgAiFunctionsRequest = z.object({
  functions: z.partialRecord(AiFunctionKey, z.boolean()),
  evidenceDocumented: z
    .object({ confirmed: z.literal(true), note: z.string().trim().min(EVIDENCE_NOTE_MIN).max(EVIDENCE_NOTE_MAX) })
    .optional(),
});
export type SaveOrgAiFunctionsRequest = z.input<typeof SaveOrgAiFunctionsRequest>;

/**
 * What a function processes about the person, for the text that informs employees (ADR 0318,
 * GDPR Art. 13(1)(e) recipients); each kind has its words in the portal's languages.
 */
export const informDataKinds = [
  "input",
  "conversation",
  "course_material",
  "companion_notes",
  "level_goal",
  "weak_topics",
  "voice",
  "speaking_tries",
  "answers",
  "documents",
  "chat_messages",
  "brief_sources",
  "board_slides",
  "media_input",
  "open_questions",
  "lab_workspace",
] as const;
export type InformDataKind = (typeof informDataKinds)[number];

/**
 * Services besides the AI providers that receive a function's data once the organisation connected
 * them: its integrations (`integration_settings.provider`) and its chat apps.
 */
export const informServices = [
  "liveavatar",
  "heygen",
  "synthesia",
  "bfl",
  "openai",
  "gemini_image",
  "firefly",
  "deepl",
  "msteams",
  "slack",
] as const;
export type InformService = (typeof informServices)[number];
/** The services' names as the information about AI functions shows them. */
export const informServiceNames: Record<InformService, string> = {
  liveavatar: "HeyGen LiveAvatar",
  heygen: "HeyGen",
  synthesia: "Synthesia",
  bfl: "Black Forest Labs (FLUX)",
  openai: "OpenAI (GPT Image)",
  gemini_image: "Google Gemini (Nano Banana)",
  firefly: "Adobe Firefly",
  deepl: "DeepL",
  msteams: "Microsoft Teams",
  slack: "Slack",
};
/** AI vendors by name in that text; `compatible` (an own server) has words of its own. */
export const informVendorNames: Record<Exclude<AiVendor, "compatible">, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  mistral: "Mistral AI",
  gemini: "Google Gemini",
  azure: "Microsoft Azure AI Speech",
  elevenlabs: "ElevenLabs",
};

/**
 * Every AI function of the portal, one system card each (ADR 0291): the handbook page "AI functions
 * and system cards" describes them in full, and the text that informs employees lists them.
 * `serves`: whose AI providers answer. organisation: the organisation's own; platform: the
 * platform's; by_account: the organisation's for its own accounts, the platform's for free learners
 * (whose account, whose AI, ADR 0109); local: the server itself, no AI provider (a statistical
 * model). `switchOff`: how an organisation switches it off (`staff_estimate`: only what others see of it, ADR 0328). `byPerson` (ADR 0301): `starts`, it runs
 * only when the person starts it (placement); `chooses`, it records only for people who switch it on
 * themselves, and is off for an organisation until it confirms its documentation (learning evidence).
 *
 * The processing list in the text that informs employees (ADR 0318): `data`, what the function
 * processes about the person; `purposes`, the AI tasks whose providers receive it (the
 * organisation's providers for these tasks are named); `services`, the other services that receive
 * it once connected. A new function, task or service needs its entry here.
 */
export const aiSystemCards = [
  {
    key: "companion",
    serves: "by_account",
    switchOff: "ai_for_learners",
    byPerson: null,
    assesses: false,
    data: ["input", "conversation", "course_material", "companion_notes"],
    purposes: ["chat.companion", "chat.memory", "chat.safety", "embeddings"],
    services: [],
  },
  {
    key: "practice",
    serves: "by_account",
    switchOff: "ai_for_learners",
    byPerson: null,
    assesses: false,
    data: ["weak_topics", "course_material"],
    purposes: ["chat.practice"],
    services: [],
  },
  {
    key: "language_partner",
    serves: "by_account",
    switchOff: "ai_for_learners",
    byPerson: null,
    assesses: false,
    data: ["input", "voice", "conversation", "level_goal"],
    purposes: ["chat.companion", "transcription.dialog", "transcription.realtime", "speech.companion", "voice.agent"],
    services: [],
  },
  {
    key: "placement",
    serves: "by_account",
    switchOff: "placement",
    byPerson: "starts",
    assesses: true,
    data: ["conversation", "answers"],
    purposes: ["chat.practice", "chat.companion"],
    services: [],
  },
  {
    key: "evidence",
    serves: "by_account",
    switchOff: "evidence",
    byPerson: "chooses",
    assesses: true,
    data: ["conversation", "level_goal"],
    purposes: ["chat.practice"],
    services: [],
  },
  {
    key: "language_feedback",
    serves: "by_account",
    switchOff: "language_feedback",
    byPerson: null,
    assesses: true,
    data: ["voice", "speaking_tries", "conversation"],
    purposes: ["chat.practice", "pronunciation.assess", "transcription.dialog"],
    services: [],
  },
  {
    key: "speech",
    serves: "by_account",
    switchOff: "providers",
    byPerson: null,
    assesses: false,
    data: ["voice", "input"],
    purposes: [
      "transcription.dictation",
      "transcription.dialog",
      "transcription.media",
      "transcription.live",
      "speech.companion",
      "speech.assistant",
      "speech.lesson",
      "speech.narration",
    ],
    services: [],
  },
  {
    key: "knowledge",
    serves: "organisation",
    switchOff: "knowledge",
    byPerson: null,
    assesses: false,
    data: ["documents", "input"],
    purposes: ["chat.knowledge", "chat.knowledge_answer", "embeddings"],
    services: [],
  },
  {
    key: "knowledge_bot",
    serves: "organisation",
    switchOff: "chat_apps",
    byPerson: null,
    assesses: false,
    data: ["chat_messages", "documents"],
    purposes: ["chat.knowledge_answer", "embeddings"],
    services: ["msteams", "slack"],
  },
  {
    key: "course_factory",
    serves: "organisation",
    switchOff: "providers",
    byPerson: null,
    assesses: false,
    data: ["brief_sources", "documents"],
    purposes: [
      "chat.course",
      "chat.studio.plan",
      "chat.studio.draft",
      "chat.studio.check",
      "chat.studio.second_check",
      "chat.studio.third_check",
      "chat.studio.blocks",
      "chat.studio.block_check",
    ],
    services: [],
  },
  {
    key: "creative_assistants",
    serves: "organisation",
    switchOff: "providers",
    byPerson: null,
    assesses: false,
    data: ["input", "board_slides"],
    purposes: ["chat.canvas", "chat.assist"],
    services: [],
  },
  {
    key: "live_tutor",
    serves: "by_account",
    switchOff: "per_course",
    byPerson: null,
    assesses: false,
    // Live tutor/presenter: voice.agent supplies OpenAI Realtime through our relay (ADR 0335).
    // chat.assist remains necessary for the moderator-approved drafts of open live questions.
    data: ["voice", "course_material", "board_slides", "open_questions"],
    purposes: ["voice.agent", "chat.assist"],
    services: ["liveavatar"],
  },
  {
    key: "media",
    serves: "organisation",
    switchOff: "providers",
    byPerson: null,
    assesses: false,
    data: ["media_input"],
    purposes: ["speech.narration"],
    services: ["heygen", "synthesia", "bfl", "openai", "gemini_image", "firefly", "deepl"],
  },
  {
    // The workplace lab's AI agent (ADR 0550): runs on the course's organisation's AI, only in a session the
    // learner starts, with the lab's fictitious mail, calendar, contacts and files; every call is in the project's log.
    key: "workplace_agent",
    serves: "organisation",
    switchOff: "per_course",
    byPerson: "starts",
    assesses: false,
    data: ["input", "lab_workspace"],
    purposes: ["lab.workplace"],
    services: [],
  },
  {
    key: "adaptive",
    serves: "local",
    switchOff: "staff_estimate",
    byPerson: null,
    assesses: true,
    data: ["answers"],
    purposes: [],
    services: [],
  },
] as const satisfies readonly {
  key: string;
  serves: string;
  switchOff: string;
  byPerson: string | null;
  assesses: boolean;
  data: readonly InformDataKind[];
  purposes: readonly AiPurpose[];
  services: readonly InformService[];
}[];
export type AiSystemCardKey = (typeof aiSystemCards)[number]["key"];
export type AiSystemCard = (typeof aiSystemCards)[number];

/**
 * Who receives each function's data in this organisation (GET /v1/admin/ai-functions/recipients,
 * ADR 0318): the vendors of its providers for the function's tasks, and the services it connected.
 * Empty where a function runs on the server alone (`local`) or nothing is connected yet.
 */
export interface AiFunctionRecipient {
  ai: AiVendor[];
  services: InformService[];
}
export interface AiFunctionRecipientsView {
  recipients: Record<AiSystemCardKey, AiFunctionRecipient>;
}
