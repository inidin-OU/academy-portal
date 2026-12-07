/** What CreativeReviews and its parts share: where a comment points, and the shapes passed down to the parts. */
import { isSceneAnchor, type CreativeAssetAnchor, type CreateCreativeFeedback } from "@academy/contracts";
import type { api } from "@/lib/api";

/** Where a comment points: a place on the canvas, a region of a picture or PDF page, or nothing. */
export type Anchor = (typeof CreateCreativeFeedback._output)["anchor"];

/** A region of one of the version's pictures or PDF pages. */
export type Region = typeof CreativeAssetAnchor._output;

/** A region of one of the version's pictures or PDF pages, or nothing when the anchor is a place on the canvas. */
export const regionOf = (a: Anchor | undefined): Region | null => (a && !isSceneAnchor(a) ? a : null);

/** The canvas place to show; `n` changes on every click, so the same place can be shown again. */
export type ReviewFocus = { at: { x: number; y: number; width: number; height: number }; n: number };

/** The Creative Space client of the signed-in person. */
export type CreativeClient = ReturnType<typeof api.creative>;

/** Runs an action with the busy flag set and shows its error, if any. */
export type RunAction = (fn: () => Promise<void>) => Promise<void>;
