import type { Claims } from "../auth/plugin.js";
import type { Sql } from "../db/client.js";
import { resolveMascot, setFile, stillAlt, stillFiles } from "../mascot/mascot.js";
import type { Mail } from "./mailer.js";

/**
 * The mascot's portrait in a few mails (ADR 0373): the set the recipient sees in the portal (the
 * operator's, their organisation's own, or none for the neutral figure), as a picture inside the mail
 * itself (a CID attachment). Never a link: the mascot's files are for signed-in people only, and a mail
 * must not carry a public picture address. Without a set, or with an organisation on the neutral
 * figure, the mail has no picture.
 *
 * Only these kinds carry it. Mails about the account's security (sign-in links, passwords, new
 * addresses, passkeys, devices), legal notices (cancelling, withdrawing, deleting, consents,
 * contracts, restrictions, the DSA's notices and statements) and payments never do: the figure stays
 * away from legal decisions (ADR 0365 §7), and nothing in a security mail should look like a
 * friendly greeting. The welcome mail confirms the address and sets a password, so it is one of them.
 */
export const MASCOT_MAIL_KINDS: readonly string[] = ["companion_news", "pro_monthly", "training_certificate"];

/** Where a template that may carry the portrait leaves its place; removed when there is none. */
export const PORTRAIT_MARK = "<!--mascot-portrait-->";

/** The portrait's Content-ID inside the mail. */
const CID = "mascot-portrait@academy";
/** A mail stays small: a portrait larger than this is left out. */
const MAX_BYTES = 150 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface MailPortrait {
  bytes: Buffer;
  alt: string;
}

/**
 * The portrait for this recipient, in their language: the set's PNG copy at 192 px (shown at 96, sharp
 * on dense screens), else at 96. Null without a set, without a PNG copy, or when anything about it is
 * off. With `brandedBy` (a mail in an organisation's own design) only the organisation's own figure:
 * the operator's figure doesn't stand in another brand's mail.
 */
export async function mailPortrait(
  sql: Sql,
  recipient: Pick<Claims, "sub" | "tid" | "kind">,
  language: string,
  brandedBy?: string,
): Promise<MailPortrait | null> {
  try {
    const set = await resolveMascot(sql, { roles: [], name: "", email: "", ...recipient });
    if (!set) return null;
    if (brandedBy && set.owner === "operator") {
      const [branded] = await sql`select 1 from portal_branding where tenant_id = ${brandedBy} and enabled`;
      if (branded) return null;
    }
    const sizes = stillFiles(set.row, "portrait", "png");
    for (const size of [192, 96]) {
      const file = await setFile(sql, set, sizes[size]);
      if (
        file &&
        file.type === "image/png" &&
        file.bytes.length <= MAX_BYTES &&
        file.bytes.subarray(0, 8).equals(PNG)
      ) {
        return { bytes: file.bytes, alt: stillAlt(set.row, "portrait", language) || set.row.name };
      }
    }
    return null;
  } catch {
    // A mail never fails for its picture.
    return null;
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Puts the portrait into a mail of `kind` at its place, as an inline attachment. Any kind not in
 * MASCOT_MAIL_KINDS, and a mail without the place, stays exactly as it was (the templates escape
 * every value, so no text can bring the place along); without a portrait the place is removed.
 */
export function withPortrait(kind: string, mail: Mail, portrait: MailPortrait | null): Mail {
  if (!MASCOT_MAIL_KINDS.includes(kind) || !mail.html.includes(PORTRAIT_MARK)) return mail;
  if (!portrait) return { ...mail, html: mail.html.replace(PORTRAIT_MARK, "") };
  const img = `<img src="cid:${CID}" width="96" height="96" alt="${esc(portrait.alt.slice(0, 200))}" style="display:block;width:96px;height:96px;margin:0 0 16px;border:0">`;
  return {
    ...mail,
    html: mail.html.replace(PORTRAIT_MARK, () => img),
    attachments: [
      ...(mail.attachments ?? []),
      {
        filename: "portrait.png",
        content: portrait.bytes,
        contentType: "image/png",
        cid: CID,
        contentDisposition: "inline",
      },
    ],
  };
}
