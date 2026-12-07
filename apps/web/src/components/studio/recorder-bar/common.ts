/** What the recorder's parts share: sizes, the mark shortcuts, file extensions and the props every panel gets. */

import type { RefObject } from "react";
import type { I18n } from "@/lib/i18n";
import type { MarkTool } from "@/lib/studio-recorder";
import type { RecorderActions } from "./actions";
import type { RecorderState, RecorderView } from "./machine";

/** The file extension for a recording's media type. */
export const extensionOf = (type: string) =>
  type.includes("mp4") ? (type.startsWith("audio") ? "m4a" : "mp4") : type.includes("ogg") ? "ogg" : "webm";

/** Classes of the small buttons in the panel. */
export const SMALL = "px-2.5 py-1 text-xs";

/** Alt plus a digit picks a mark tool. */
export const SHORTCUTS: Record<string, MarkTool> = { "1": "rect", "2": "arrow", "3": "pen", "4": "text" };

/** Wide rather than tall: everything for a recording fits side by side, without scrolling. */
export const WINDOW = { width: 780, height: 560 };

/** While a whole screen is recorded, the controls shrink to this, so they cover as little as possible. */
export const PILL = { width: 300, height: 120 };

/** Width of the side panel when no window of its own could be opened. */
export const SIDEBAR = 320;

/** What every panel of the recorder is drawn from: the state, its derived values, the actions and the texts. */
export interface PanelProps {
  state: RecorderState;
  view: RecorderView;
  actions: RecorderActions;
  t: I18n["t"];
  /** The camera preview's video element, filled by the provider. */
  previewVideo: RefObject<HTMLVideoElement | null>;
  /** The live video of a camera recording, filled by the provider. */
  live: RefObject<HTMLVideoElement | null>;
}
