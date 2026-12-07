/** The fields and permissions the learn tools share. */
import { z } from "zod";

/**
 * Learning on one's own (ADR 0175). The companion's memory, path, wishes and orders; Pro
 * (planner, goals, documents, flashcards, insights); the code lab; course runs of one's own; one's
 * account, calendar, purchases and Premium. Everyone may use them; Pro and the lab check their own
 * conditions, and paid steps say what they cost before they run.
 */
export const id = (what: string) => z.uuid().describe(`${what} id`);
export const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
export const empty = z.object({});
export const learn = "learn" as const;
