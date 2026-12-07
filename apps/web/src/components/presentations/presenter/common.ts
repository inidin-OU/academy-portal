/** The presenter's constants and types: languages, the dialog's frame, the session's timings and phases. */

/** The languages a presenter can speak, offered in the dialog. */
export const LANGUAGES = ["en", "de", "fr", "es", "it", "nl", "pt", "pl"] as const;
/** The backdrop and centring of the presenter dialog. */
export const DIALOG = "fixed inset-0 z-[60] grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm";
/** After the last slide was said, the session ends by itself unless the viewer goes on. */
export const END_AFTER_LAST_MS = 60_000;
/** How long the first slide waits for a greeting to start; one that never starts doesn't hold it up. */
export const GREETING_WAIT_MS = 3000;
/** The longest a greeting that started may hold up the first slide when its end is never reported. */
export const GREETING_MAX_MS = 15_000;

/** Whether the presenter's session is off, being started, or running. */
export type Phase = "idle" | "connecting" | "live";
/** What the presenter is doing: greeting, about to say or saying a slide's script, done, or answering a question. */
export type Speech = "greeting" | "requested" | "speaking" | "idle" | "asking";

/** A minutes field's value as a whole number from 1 to `max` (an empty or wrong entry counts as 1). */
export const minutes = (v: string, max: number) => Math.max(1, Math.min(max, Math.round(Number(v) || 1)));
