/** A helper the kit contracts share; kits.ts does not export it. */
import { z } from "zod";

/** A trimmed, non-empty text of at most `max` characters. */
export const text = (max: number) => z.string().trim().min(1).max(max);
