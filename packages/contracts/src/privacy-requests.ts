import { z } from "zod";

const name = z.string().trim().min(2).max(120);
const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
/** A field people never see; a bot that fills it gets the usual answer and nothing is kept. */
const honeypot = z.string().max(200).default("");

/**
 * What a person asks about the data held on them (/data-request): the GDPR rights (Art. 15–21)
 * plus the opt-out of sale or sharing that Global Privacy Control signals.
 */
export const DATA_REQUEST_KINDS = [
  "access",
  "portability",
  "correction",
  "deletion",
  "restriction",
  "objection",
  "optOut",
  "other",
] as const;
export type DataRequestKind = (typeof DATA_REQUEST_KINDS)[number];

/** A data request; it counts only once the person confirms it from their mailbox. */
export const DataRequest = z.object({
  name,
  email,
  kind: z.enum(DATA_REQUEST_KINDS),
  details: z.string().trim().max(5000).default(""),
  website: honeypot,
});
export type DataRequest = z.input<typeof DataRequest>;

/** A data request made while signed in: name and address are the account's, nothing to confirm. */
export const MyDataRequest = z.object({
  kind: z.enum(DATA_REQUEST_KINDS),
  details: z.string().trim().max(5000).default(""),
});
export type MyDataRequest = z.input<typeof MyDataRequest>;
export interface MyDataRequestReceipt {
  ok: true;
  id: string;
}

/** The link from the confirmation mail. */
export const DataRequestConfirm = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/) });
export interface DataRequestConfirmation {
  ok: true;
  kind: DataRequestKind;
}

export interface PublicFormReceipt {
  ok: true;
}
