/** What the deck item's views share: the rounding of an item's corners. */
import type { DeckItem } from "@academy/contracts";

/** The corner radius of an item: the given share of its shorter side. */
export const corner = (item: DeckItem, share: number) => Math.min(item.w, item.h) * share;
