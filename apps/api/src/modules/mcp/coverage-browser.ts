// Routes without an MCP tool that only a browser or the learning app calls about itself (ADR 0175), out of coverage.ts.
import type { Exclusion } from "./coverage.js";

/** What the recorder in a host's browser and the pages and the app report about themselves: never an agent's call. */
export const BROWSER_EXCLUSIONS: readonly Exclusion[] = [
  {
    match: /^PUT \/v1\/live-sessions\/\{\}\/recording-consent$/,
    reason:
      "a participant's own consent to being recorded in a live session, given or withdrawn by the person in the room or on the session's page after reading what is recorded; the route refuses access tokens (ADR 0309)",
  },
  {
    match: /^GET \/v1\/live-sessions\/\{\}\/recording-consents$/,
    reason:
      "who may be recorded right now, read by the recorder running in the host's browser; nobody else learns who declined (ADR 0309)",
  },
  {
    match: /^PUT \/v1\/live-sessions\/\{\}\/recording$/,
    reason:
      "a live session's recording is uploaded by the recorder running in the host's browser when the session ends; it is far larger than the about 4 MB a file can have through an assistant",
  },
  {
    match: /^POST \/v1\/(client-errors|app\/errors)$/,
    reason:
      "the errors the portal's pages and the learning app report about themselves (ADR 0669): telemetry a browser or the app sends, never an agent; the console's Logs → Errors and events shows them",
  },
];
