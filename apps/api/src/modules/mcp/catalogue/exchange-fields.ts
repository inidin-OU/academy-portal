/** The fields and permissions the exchange tools share. */
import { z } from "zod";

/**
 * Exchange (ADR 0175). Mentoring workspaces (plan, courses, documents, whiteboards and
 * diagrams, appointments), mentors' packages and buying them; the community board with its
 * moderation; the messages' contacts, blocking and reporting; conversations with the platform's
 * team; support tickets and their prepared answers. Text sent in the person's name (posts, replies,
 * messages) goes out only after the person saw it and agreed; reporting and blocking people only on
 * their explicit wish; paid packages name their price first.
 */
export const id = (what: string) => z.uuid().describe(`${what} id`);
export const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
export const paid = z
  .literal(true)
  .describe("Must be true: this costs money. Tell the user the price and ask before setting it.");
export const empty = z.object({});
export const learn = "learn" as const;
export const mentor = "mentor" as const;
export const moderators = ["teach", "manageOrg"] as const;
export const SHOW_FIRST = "Show the person the exact text and send it only after they agreed.";

export const workspace = z.object({ id: id("Mentoring workspace") });
export const ticket = z.object({ id: id("Ticket") });
export const post = z.object({ id: id("Community post") });
/** A post's text: Markdown in body (or a TipTap document in doc), with files uploaded in the portal. Plain object: the contract's is refined. */
export const postText = {
  body: z.string().trim().max(20000).optional().describe("The text, in Markdown"),
  doc: z.unknown().optional().describe("Instead of body: a rich-text (TipTap) document; usually leave it out"),
  files: z.array(z.uuid()).max(10).optional().describe("Ids of files already uploaded for this post"),
};
