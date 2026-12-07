/** The fields the core tools share. */
import { z } from "zod";

export const id = (what: string) => z.uuid().describe(`${what} id`);
export const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
export const empty = z.object({});
