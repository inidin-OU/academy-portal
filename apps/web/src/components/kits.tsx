"use client";

/**
 * The topic kits in the platform's course studio (ADR 0179, 0181, 0185): a topic's design (what
 * is asked, objectives, structure, didactics), the factory's jobs with their steps to approve or
 * send back, the blocks with their versions and checks, and what the research agent found. The
 * topic opens on its next steps (ADR 0226) and can be archived or deleted.
 *
 * The parts are in kits/: one file per part of a topic; KitsPanel is in kits/panel.tsx.
 */

export { KitsPanel } from "./kits/panel";
