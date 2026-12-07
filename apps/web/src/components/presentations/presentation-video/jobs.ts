// PresentationVideoDialog's pure parts: the slides of a presentation, a new agent brief, what holds a start back,
// how many pictures a start takes, and the job each way is started with.
import type {
  AiAvatar,
  CreateAvatarJobRequest,
  Presentation,
  PresentationVideoPromptRequest,
} from "@academy/contracts";
import { framesOf } from "@/lib/deck";
import type { I18n } from "@/lib/i18n";
import { PROVIDER_NAMES } from "@/components/integration-settings";
import { MAX_AGENT_FILES, type Slide, type Way } from "./common";

/** The slides of a presentation: a PDF's pages (no texts yet), or a canvas deck's frames along its path. */
export function slidesOf(presentation: Presentation, t: I18n["t"]): Slide[] {
  if (presentation.kind === "pdf")
    return presentation.pages.map((_, i) => ({
      title: t("studio.presentations.video.page", { n: i + 1 }),
      script: "",
      page: i + 1,
    }));
  const deck = presentation.deck;
  if (!deck) return [];
  const frames = new Map(framesOf(deck).map((f) => [f.id, f]));
  return deck.path.flatMap((id) => {
    const f = frames.get(id);
    return f ? [{ title: f.title, script: f.script?.trim() || f.notes.trim(), frame: f }] : [];
  });
}

/** The Video Agent's brief, as the dialog asks for it. */
export type Brief = Omit<PresentationVideoPromptRequest, "scripts" | "language">;

/** A new brief: landscape, professional, with the slides and their texts. */
export const newBrief = (): Brief => ({
  audience: "",
  goal: "",
  tone: "professional",
  orientation: "landscape",
  describeStyle: true,
  withSlides: true,
  useScripts: true,
  callToAction: "",
});

/** Where the avatar sits on a Synthesia slide. */
export interface Placement {
  style: "circular" | "rectangular";
  align: "left" | "center" | "right";
  scale: number;
}

/** What the chosen ways still need before they start. */
export interface Readiness {
  ways: Set<Way>;
  slidesWay: boolean;
  missing: number[];
  synthAvatar: AiAvatar | null;
  heyAvatar: AiAvatar | null;
  heyVoice: string;
  presence: "all" | "ends" | "voice";
  prompt: string;
}

/** Why the chosen ways can't start yet (slide texts, an avatar, a voice, the agent's prompt), or null. */
export function blockedReason(t: I18n["t"], r: Readiness): string | null {
  const { ways, slidesWay, missing, synthAvatar, heyAvatar, heyVoice, presence, prompt } = r;
  if (slidesWay && missing.length) return t("studio.presentations.video.textsMissing", { count: missing.length });
  if (ways.has("synthesia") && !synthAvatar)
    return t("studio.presentations.video.chooseAvatar", { provider: PROVIDER_NAMES.synthesia });
  if (ways.has("heygen") && !heyAvatar)
    return t("studio.presentations.video.chooseAvatar", { provider: PROVIDER_NAMES.heygen });
  if (ways.has("heygen") && presence !== "all" && !heyVoice) return t("studio.presentations.video.voiceNeeded");
  if (ways.has("agent") && !prompt.trim()) return t("studio.presentations.video.promptMissing");
  return null;
}

/** How many slide pictures a start takes: all for a slides way, the agent's first few, or none. */
export const pictureCount = (slidesWay: boolean, agentNeedsPictures: boolean | undefined, slides: number) =>
  slidesWay ? slides : agentNeedsPictures ? Math.min(MAX_AGENT_FILES, slides) : 0;

/** A job's title: the title, and the way's name when several ways are compared. */
export const jobName = (t: I18n["t"], title: string, compare: boolean) => (w: Way) =>
  compare ? `${title.trim()} · ${t(`studio.presentations.video.ways.${w}`)}`.slice(0, 200) : title.trim();

/** What every job is made of: the presentation, its texts and pictures, and the choices for each way. */
export interface JobParts {
  named: (w: Way) => string;
  language: string;
  presentationId: string;
  pdfMaterial: boolean | undefined;
  names: string[];
  slides: Slide[];
  filled: string[];
  prompt: string;
  brief: Brief;
  styleId: string;
  brandKitId: string;
  synthAvatar: AiAvatar | null;
  synthVoice: string;
  heyAvatar: AiAvatar | null;
  heyVoice: string;
  placement: Placement;
  presence: "all" | "ends" | "voice";
  test: boolean;
}

/** The Video Agent's job: its prompt and brief, the avatar, voice, style and brand kit, and slide pictures. */
function agentJob(w: Way, p: JobParts): CreateAvatarJobRequest {
  const { named, language, prompt, brief, pdfMaterial, presentationId, heyAvatar, heyVoice, styleId, brandKitId } = p;
  return {
    kind: "agent",
    provider: "heygen",
    title: named(w),
    language,
    prompt: prompt.trim(),
    orientation: brief.orientation,
    presentationIds: pdfMaterial && !brief.withSlides ? [presentationId] : [],
    ...(heyAvatar ? { avatarId: heyAvatar.id } : {}),
    ...(heyVoice ? { voiceId: heyVoice } : {}),
    ...(styleId ? { styleId } : {}),
    ...(brandKitId ? { brandKitId } : {}),
    ...(brief.withSlides && p.names.length
      ? { slideImages: { presentationId, images: p.names.slice(0, MAX_AGENT_FILES) } }
      : {}),
  };
}

/** A slides job (Synthesia or HeyGen): every slide's picture with its text, the avatar and where it sits. */
function slidesJob(w: "synthesia" | "heygen", p: JobParts): CreateAvatarJobRequest {
  const avatar = w === "synthesia" ? p.synthAvatar! : p.heyAvatar!;
  const voice = w === "synthesia" ? p.synthVoice.trim() : p.heyVoice;
  return {
    kind: "slides",
    provider: w,
    title: p.named(w),
    language: p.language,
    presentationId: p.presentationId,
    avatarId: avatar.id,
    ...(voice ? { voiceId: voice } : {}),
    slides: p.slides.map((_, i) => ({ image: p.names[i]!, script: p.filled[i]! })),
    placement: p.placement,
    presence: p.presence,
    test: w === "synthesia" && p.test,
  };
}

/** The job one way is started with. */
export const jobOf = (w: Way, parts: JobParts): CreateAvatarJobRequest =>
  w === "agent" ? agentJob(w, parts) : slidesJob(w, parts);
