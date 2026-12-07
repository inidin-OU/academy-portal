/** One item of a canvas deck as it shows on a slide, and all items of a deck on the world layer. */
import type { CSSProperties } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ContentLink } from "@/components/external-link";
import type { CanvasDeck, DeckItem } from "@academy/contracts";
import { apiUrl } from "@/lib/api";
import { linesOf, resolveConnectors } from "@/lib/deck";
import { AvatarView } from "./presenter";
import { RichText } from "./rich-text";
import { AiMarks, DeckDesign, SlideBackdrop, useSlideGround } from "./slide-design";
import { AiMark } from "./deck-item/ai-mark";
import { corner } from "./deck-item/common";
import { MediaView } from "./deck-item/media";
import { SlotView } from "./deck-item/slot-view";
import { TableView } from "./deck-item/table";

export { DeckVideos } from "./deck-item/media";
export { tableColumns, TableView } from "./deck-item/table";

/** A slide without a colour of its own: white, set off from the canvas by a hairline and a soft shadow. */
export const SLIDE_FILL = "#ffffff";

/** Markdown on the canvas: sizes relative to the text item's font size, so text scales with the camera. */
const components: Components = {
  h1: (p) => <h2 className="mb-[0.3em] text-[1.6em] leading-tight font-bold" {...p} />,
  h2: (p) => <h3 className="mb-[0.3em] text-[1.3em] leading-tight font-bold" {...p} />,
  h3: (p) => <h4 className="mb-[0.3em] text-[1.1em] font-semibold" {...p} />,
  p: (p) => <p className="mb-[0.4em] leading-snug last:mb-0" {...p} />,
  ul: (p) => <ul className="mb-[0.4em] list-disc space-y-[0.15em] pl-[1.2em]" {...p} />,
  ol: (p) => <ol className="mb-[0.4em] list-decimal space-y-[0.15em] pl-[1.4em]" {...p} />,
  a: ({ href, node: _, ...p }) => <ContentLink href={href} className="underline" {...p} />,
  code: (p) => <code className="rounded bg-black/5 px-[0.2em]" {...p} />,
  img: () => null,
};

/** How an item stands while presenting: hidden until its click, whether its sound or film runs now, and the clicks done on its slide (for texts that come line by line). */
export interface ItemState {
  hidden?: boolean;
  playing?: boolean;
  clicks?: number;
}

const effectTransform = (item: DeckItem, hidden: boolean) => {
  const turn = item.rotation ? `rotate(${item.rotation}deg)` : "";
  if (!hidden || !item.effect || item.effect === "fade") return turn || undefined;
  return item.effect === "rise" ? `${turn} translateY(${Math.round(item.h * 0.25)}px)` : `${turn} scale(0.6)`;
};

/** A linked item's mark: presenting, a click on it flies to its frame (see DeckPlayer). */
type LinkAttrs = { "data-link"?: string };

/**
 * How many lines of a text that comes line by line show after the clicks done on its slide (all of them
 * outside presenting).
 */
const revealed = (item: DeckItem, state: ItemState | undefined) => {
  const lines = linesOf(item);
  if (!lines || state?.clicks === undefined) return undefined;
  return Math.max(0, state.clicks - lines.from + 1);
};

/** Where an item stands and how it shows: its place, its effect while hidden, and stepping back while faded. */
function itemStyle(item: DeckItem, state: ItemState | undefined, faded: boolean): CSSProperties {
  const hidden = !!state?.hidden;
  return {
    cursor: item.link ? "pointer" : undefined,
    left: item.x,
    top: item.y,
    width: item.w,
    height: item.h,
    transform: effectTransform(item, hidden),
    ...(state && (item.appear || item.disappear)
      ? {
          opacity: hidden ? 0 : 1,
          transition: "opacity 0.6s ease, transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1)",
          pointerEvents: hidden ? "none" : undefined,
        }
      : {}),
    // Editing one slide: the others step back.
    ...(faded ? { opacity: 0.35, filter: "saturate(0.6)" } : {}),
  };
}

/** What a slide's frame is drawn with: the frame, its style and link, whether the editor shows it, its ground. */
interface FrameShow {
  item: Extract<DeckItem, { type: "frame" }>;
  style: CSSProperties;
  linkAttrs: LinkAttrs;
  outline: boolean;
  ground: string | null | undefined;
}

/** A slide: white or a pastel, rounded, a hairline and a soft shadow, its design's backdrop inside. */
function frameElement({ item, style, linkAttrs, outline, ground }: FrameShow) {
  const round = item.shape === "circle";
  const s = Math.min(item.w, item.h);
  return (
    <div
      {...linkAttrs}
      className="absolute"
      style={{
        ...style,
        // Slides stand out from the canvas: white or a pastel, rounded corners, a hairline and a soft shadow.
        background: item.fill ?? ground ?? SLIDE_FILL,
        // A design's bands and shapes bleed off the slide's edge.
        overflow: item.role ? "hidden" : undefined,
        borderRadius: round ? "50%" : s * 0.035,
        border: `${Math.max(1, s * 0.0025)}px solid ${outline ? "rgba(15, 59, 95, 0.28)" : "rgba(15, 59, 95, 0.1)"}`,
        boxShadow: `0 ${s * 0.012}px ${s * 0.05}px rgba(15, 23, 42, 0.1), 0 ${s * 0.002}px ${s * 0.006}px rgba(15, 23, 42, 0.06)`,
      }}
    >
      <SlideBackdrop frame={item} />
    </div>
  );
}

/** A line, an ellipse or a box, its stroke growing with its size. */
function shapeElement(item: Extract<DeckItem, { type: "shape" }>, style: CSSProperties, linkAttrs: LinkAttrs) {
  const stroke = Math.max(2, Math.min(Math.max(item.w, item.h) * 0.006, 40));
  if (item.shape === "line") {
    return (
      <svg
        {...linkAttrs}
        className="absolute overflow-visible"
        style={style}
        viewBox={`0 0 ${item.w} ${item.h}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        <line
          x1={0}
          y1={item.flip ? item.h : 0}
          x2={item.w}
          y2={item.flip ? 0 : item.h}
          stroke={item.stroke}
          strokeWidth={stroke}
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <div
      {...linkAttrs}
      className="absolute"
      style={{
        ...style,
        borderRadius: item.shape === "ellipse" ? "50%" : corner(item, 0.06),
        background: item.fill ?? "transparent",
        border: `${stroke}px solid ${item.stroke}`,
      }}
    />
  );
}

/** A picture, cover-cut and rounded or whole, with its AI mark where a model made it. */
function imageElement(
  item: Extract<DeckItem, { type: "image" }>,
  style: CSSProperties,
  linkAttrs: LinkAttrs,
  imageBase: string,
) {
  return (
    <>
      <img
        {...linkAttrs}
        src={apiUrl(`${imageBase}${item.image}`)}
        alt={item.alt ?? ""}
        draggable={false}
        className={`absolute max-w-none ${item.cover ? "object-cover" : "object-contain"}`}
        style={{ ...style, borderRadius: item.cover ? corner(item, 0.03) : undefined }}
      />
      {item.ai && <AiMark item={item} style={style} />}
    </>
  );
}

/**
 * One item of a canvas deck, positioned in world coordinates (its parent is the world layer).
 * Pictures and films carry max-w-none: the world layer has no width, and the base styles' max-width
 * of 100% would make them 0 wide.
 * `outline`: the editor's view, where placeholders show; `state`: how it stands while presenting.
 */
export function DeckItemView({
  item,
  imageBase,
  outline = false,
  state,
  faded = false,
}: {
  item: DeckItem;
  imageBase: string;
  outline?: boolean;
  state?: ItemState;
  faded?: boolean;
}) {
  // Presenting: a click on a linked item flies to its frame (see DeckPlayer).
  const linkAttrs = item.link ? { "data-link": item.link } : {};
  const hidden = !!state?.hidden;
  const ground = useSlideGround(item);
  const style = itemStyle(item, state, faded);
  switch (item.type) {
    case "frame":
      return frameElement({ item, style, linkAttrs, outline, ground });
    case "text":
      return (
        <div
          {...linkAttrs}
          className="absolute break-words"
          style={{ ...style, fontSize: item.fontSize, color: item.color, textAlign: item.align }}
        >
          {item.doc ? (
            <RichText doc={item.doc} revealed={revealed(item, state)} effect={item.effect} />
          ) : (
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
              {item.text}
            </ReactMarkdown>
          )}
        </div>
      );
    case "image":
      return imageElement(item, style, linkAttrs, imageBase);
    case "board":
      return (
        <img
          {...linkAttrs}
          src={apiUrl(`${imageBase}${item.image}`)}
          alt={item.title}
          draggable={false}
          className="absolute max-w-none bg-white object-contain"
          style={{ ...style, borderRadius: corner(item, 0.03) }}
        />
      );
    case "media":
      return (
        <>
          <MediaView
            item={item}
            imageBase={imageBase}
            style={style}
            playing={!!state?.playing && !hidden}
            editing={outline}
          />
          {item.ai && <AiMark item={item} style={style} />}
        </>
      );
    case "slot":
      return outline ? <SlotView item={item} style={style} /> : null;
    case "table":
      return <TableView item={item} style={style} revealed={revealed(item, state)} linkAttrs={linkAttrs} />;
    case "avatar":
      return <AvatarView item={item} style={style} editing={outline} />;
    case "shape":
      return shapeElement(item, style, linkAttrs);
  }
}

/** All items of a deck on the world layer; `stateOf` says how each stands while presenting. */
export function DeckItems({
  deck,
  imageBase,
  outline,
  hide,
  stateOf,
}: {
  deck: CanvasDeck;
  imageBase: string;
  outline?: boolean;
  hide?: string | null;
  stateOf?: (item: DeckItem) => ItemState;
}) {
  return (
    <DeckDesign deck={deck}>
      {resolveConnectors(deck)
        .items.filter((item) => item.id !== hide)
        .map((item) => (
          <DeckItemView key={item.id} item={item} imageBase={imageBase} outline={outline} state={stateOf?.(item)} />
        ))}
      <AiMarks deck={deck} />
    </DeckDesign>
  );
}
