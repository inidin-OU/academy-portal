/**
 * What the organisation mascot's routes read from a request before any change: the slot or speech loop named in the
 * address, the languages of texts, and the confirmation that the organisation holds the rights to the pictures.
 */
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { HttpError } from "../../errors.js";
import { SLOT, VARIANT } from "../own-set.js";
import { isSpeechVariant, slotSpec, SPEECH_VARIANTS } from "../slots.js";

export const Language = z.string().regex(/^[a-z]{2}$/, "a two-letter language");
const Rights = z.literal(true, { message: "confirm that the organisation holds the rights to these pictures" });

export const slotOf = (req: FastifyRequest) => {
  const { slot } = req.params as { slot: string };
  if (!SLOT.test(slot) || !slotSpec(slot)) throw new HttpError(404, "mascot_slot_unknown", "there is no such slot");
  return slot;
};
export const variantOf = (req: FastifyRequest) => {
  const { variant } = req.params as { variant: string };
  if (!VARIANT.test(variant) || !isSpeechVariant(variant))
    throw new HttpError(404, "mascot_speech_unknown", `no such speech loop; there are ${SPEECH_VARIANTS.join(", ")}`);
  return variant;
};
export const rightsInQuery = (req: FastifyRequest) => {
  if ((req.query as { rights?: unknown }).rights !== "confirmed")
    throw new HttpError(
      400,
      "mascot_rights_unconfirmed",
      "confirm that the organisation holds the rights to these pictures",
    );
};
export const rightsInBody = (body: unknown) => {
  if (!Rights.safeParse((body as { rights?: unknown } | null)?.rights).success)
    throw new HttpError(
      400,
      "mascot_rights_unconfirmed",
      "confirm that the organisation holds the rights to these pictures",
    );
};
