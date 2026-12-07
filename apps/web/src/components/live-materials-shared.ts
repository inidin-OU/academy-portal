// What the live materials view and its pieces share: the library's tabs, a material's key and course item types.

/** The library's tabs, in order. */
export const TABS = ["presentations", "whiteboards", "diagrams", "recordings", "course"] as const;
/** One tab of the library. */
export type Tab = (typeof TABS)[number];
/** A material's key in lists: its kind and id. */
export const keyOf = (r: { kind: string; id: string }) => `${r.kind}:${r.id}`;

/** Course item types that can be shown on the stage. */
export const PRESENTABLE_ITEMS = ["video", "presentation", "reading", "live_recording", "diagram"];
/** How a course item is named in a list (a session recording is a video). */
export const itemType = (type: string) =>
  type === "live_recording" ? "video" : (type as "video" | "presentation" | "reading" | "diagram");
