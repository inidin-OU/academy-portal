/** Small deck helpers that the slide groups and the connectors both use. */

import type { CanvasDeck, DeckFrame, DeckItem } from "@academy/contracts";

/** The frames (slides) of a deck, in drawing order. */
export const framesOf = (deck: CanvasDeck) => deck.items.filter((i): i is DeckFrame => i.type === "frame");

/** The middle of a box. */
export const centreOf = (i: { x: number; y: number; w: number; h: number }) => ({ x: i.x + i.w / 2, y: i.y + i.h / 2 });

/** Whether an item is a line joining two frames, which follows them instead of belonging to a slide. */
export const isConnector = (i: DeckItem) => i.type === "shape" && Boolean(i.from || i.to);
