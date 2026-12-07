/** The creative tools, part 3 of 3, in the catalogue's order. */
import { AskCanvasAssistant } from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { id, paid, learn, room } from "./creative-fields.js";

export const creativeTools3: ToolSpec[] = [
  // ── The canvas assistant ───────────────────────────────────────────────────
  {
    name: "creative_assistant_access",
    title: "Canvas assistant availability",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/assistant",
    input: room,
    description:
      "Whether the portal's canvas assistant is there for me in a room, whose AI pays for it (organisation, platform or my Pro quota) and why not if it isn't.",
  },
  {
    name: "ask_canvas_assistant",
    title: "Ask the canvas assistant",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/assistant",
    input: AskCanvasAssistant.extend({ id: id("Room"), artifactId: id("Canvas"), confirm: paid }),
    dangerous: true,
    description:
      "Have the portal's canvas assistant plan parts for a canvas (notes, texts, tables, diagrams, a template). Each request uses the AI budget shown by creative_assistant_access (the organisation's, the platform's or the person's Pro quota): name it and ask first. It returns a plan only; nothing is put on the canvas until it is drawn with save_creative_canvas_elements.",
  },
];
