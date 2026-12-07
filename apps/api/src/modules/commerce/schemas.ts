import { z } from "zod";
import { CheckoutVoucherRequest, ORGANISATION_LEGAL_DOCUMENTS } from "@academy/contracts";

// The path, query and body schemas the commerce routes share.

export const SlugParams = z.object({ slug: z.string().min(1).max(80) });
export const LegalDocParams = z.object({ slug: z.string().min(1).max(80), doc: z.enum(ORGANISATION_LEGAL_DOCUMENTS) });
export const CourseParams = z.object({ slug: z.string().min(1).max(80), id: z.uuid() });
export const IdParams = z.object({ id: z.uuid() });
export const InviteQuery = z.object({ invite: z.string().max(64).optional() });
export const CheckoutBody = CheckoutVoucherRequest.extend({ invite: z.string().max(64).optional() });
