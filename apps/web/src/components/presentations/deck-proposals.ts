// Pending slide proposals retain their original target while the trainer reviews or reorders the deck.
import type { SlideAssistantAction } from "@academy/contracts";

/** A slide on the editor path, with its stable id and current displayed number. */
export interface SlideChoice {
  id: string;
  n: number;
  title: string;
}

/** A picture made in the conversation, with its id for the assistant and its file in the deck. */
export interface MadeImage {
  id: string;
  image: string;
  prompt: string;
  generator: string;
}

/** A change shown to the trainer, including the image once its generation has been approved. */
export interface Proposal {
  action: SlideAssistantAction;
  targetId: string | null;
  state: "waiting" | "generating" | "ready" | "applied" | "failed";
  image?: MadeImage;
}

/** Records the target from the deck the trainer saw when sending the request. */
export function pendingProposal(action: SlideAssistantAction, slides: SlideChoice[]): Proposal {
  return { action, targetId: slides.find((s) => s.n === action.slide)?.id ?? null, state: "waiting" };
}

/** The current number of the target the trainer reviewed. A removed target cannot receive the change. */
export function actionForSlide(
  p: Proposal,
  slides: SlideChoice[],
  imageTarget: string | null,
): SlideAssistantAction | null {
  if (p.action.type === "add_slide" && (p.action.slide === null || p.action.slide === 0)) return p.action;
  const slide = slides.find((s) => s.id === (p.image ? imageTarget : p.targetId));
  if (!slide) return null;
  return p.image
    ? { ...p.action, type: "place_image", image: p.image.id, slide: slide.n }
    : { ...p.action, slide: slide.n };
}

/** Applies one explicit click. Generation and placement have separate confirmations, even for the same suggestion. */
export async function acceptProposal(
  p: Proposal,
  imageTarget: string | null,
  editor: {
    claimed: WeakSet<Proposal>;
    slides: SlideChoice[];
    update: (next: Proposal) => void;
    generate: (prompt: string) => Promise<MadeImage>;
    apply: (action: SlideAssistantAction) => boolean;
  },
) {
  if (p.state === "applied" || p.state === "generating" || editor.claimed.has(p)) return;
  editor.claimed.add(p);
  try {
    if (p.action.type === "propose_image" && !p.image && p.action.prompt) {
      editor.update({ ...p, state: "generating" });
      const image = await editor.generate(p.action.prompt);
      editor.update({ ...p, image, state: "ready" });
      return;
    }
    const action = actionForSlide(p, editor.slides, imageTarget);
    editor.update(action && editor.apply(action) ? { ...p, action, state: "applied" } : { ...p, state: "failed" });
  } catch (error) {
    editor.update({ ...p, state: "failed" });
    throw error;
  }
}
