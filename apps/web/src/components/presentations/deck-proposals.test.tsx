// The deck changes and the image provider await separate reviews in the editor.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SlideAssistantAction } from "@academy/contracts";
import { DeckProposalCard } from "./deck-assistant-parts";
import { acceptProposal, pendingProposal, type Proposal } from "./deck-proposals";

const slides = [
  { id: "garden", n: 1, title: "Garden" },
  { id: "orchard", n: 2, title: "Orchard" },
];
const base: SlideAssistantAction = {
  type: "add_text",
  slide: 2,
  heading: null,
  bullets: [],
  paragraph: null,
  table: [],
  prompt: null,
  image: null,
};
const picture = { id: "picture-1", image: "pear.png", prompt: "A pear", generator: "Fixture" };
const editor = () => ({
  claimed: new WeakSet<Proposal>(),
  slides,
  update: vi.fn<(p: Proposal) => void>(),
  generate: vi.fn(async () => picture),
  apply: vi.fn(() => true),
});

describe("slide proposal review", () => {
  it("shows the target and actual table cells before the trainer applies the change", () => {
    const accept = vi.fn();
    const proposal = pendingProposal(
      {
        ...base,
        type: "add_table",
        heading: "Fruit harvest",
        table: [
          ["Tree", "Season"],
          ["Pear", "Autumn"],
        ],
      },
      slides,
    );
    const html = renderToStaticMarkup(
      <DeckProposalCard
        p={proposal}
        slides={slides}
        current={2}
        images={[]}
        imageBase="/"
        generators={[]}
        accept={accept}
        t={(key) => key}
      />,
    );
    for (const text of [
      "2. Orchard",
      "Fruit harvest",
      "Tree",
      "Season",
      "Pear",
      "Autumn",
      "studio.presentations.assistant.apply",
    ])
      expect(html).toContain(text);
    expect(accept).not.toHaveBeenCalled();
  });

  it("applies once to the same slide after reordering and keeps a removed target untouched", async () => {
    const original = pendingProposal({ ...base, paragraph: "Pears ripen in autumn." }, slides);
    const context = editor();
    context.slides = [
      { ...slides[1]!, n: 1 },
      { ...slides[0]!, n: 2 },
    ];
    await Promise.all([acceptProposal(original, null, context), acceptProposal(original, null, context)]);
    expect(context.apply).toHaveBeenCalledExactlyOnceWith({ ...original.action, slide: 1 });
    const removed = pendingProposal({ ...base, type: "add_slide", heading: "Picking pears" }, slides);
    context.slides = [slides[0]!];
    await acceptProposal(removed, null, context);
    expect(context.apply).toHaveBeenCalledTimes(1);
    expect(context.update).toHaveBeenLastCalledWith({ ...removed, state: "failed" });
  });

  it("shows the image prompt for approval before any generated file exists", () => {
    const accept = vi.fn();
    const p = pendingProposal({ ...base, type: "propose_image", prompt: "A pencil drawing of a pear tree" }, slides);
    const html = renderToStaticMarkup(
      <DeckProposalCard
        p={p}
        slides={slides}
        current={2}
        images={[]}
        imageBase="/"
        generators={["bfl"]}
        accept={accept}
        t={(key) => key}
      />,
    );
    expect(html).toContain("A pencil drawing of a pear tree");
    expect(html).toContain("studio.presentations.assistant.generate");
    expect(html).not.toContain("<img");
    expect(accept).not.toHaveBeenCalled();
  });

  it("generates once per confirmation and places only on a second explicit click", async () => {
    const proposal = pendingProposal({ ...base, type: "propose_image", prompt: picture.prompt }, slides);
    const context = editor();
    expect(context.generate).not.toHaveBeenCalled();
    await Promise.all([acceptProposal(proposal, null, context), acceptProposal(proposal, null, context)]);
    expect(context.generate).toHaveBeenCalledExactlyOnceWith(picture.prompt);
    expect(context.apply).not.toHaveBeenCalled();
    const ready = context.update.mock.lastCall![0];
    expect(ready).toMatchObject({ state: "ready", image: picture });
    await Promise.all([acceptProposal(ready, "garden", context), acceptProposal(ready, "garden", context)]);
    expect(context.apply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: "place_image", image: picture.id, slide: 1 }),
    );
    expect(context.generate).toHaveBeenCalledTimes(1);
  });
});
