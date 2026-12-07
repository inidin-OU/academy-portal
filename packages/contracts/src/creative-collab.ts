import { z } from "zod";
export const CreativeTextUpdate = z.object({
  requestId: z.uuid(),
  update: z
    .string()
    .min(4)
    .max(5_592_408)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/),
});
export type CreativeTextUpdate = z.infer<typeof CreativeTextUpdate>;
export interface CreativeTextTicket {
  ticket: string;
  socketUrl: string;
  expiresAt: string;
}
export interface CreativeTextAck {
  requestId: string;
  revision: number;
  vector: string;
}
export type CreativeTextFrame =
  | {
      op: "state";
      revision: number;
      editable: boolean;
      update: string | null;
      vector: string | null;
      text: string | null;
      title: string;
    }
  | { op: "presence"; members: { id: string; name: string }[] }
  | { op: "error"; code: string };
