import { z } from "zod";
export const CreateCreativeVariant = z.object({ requestId: z.uuid(), title: z.string().trim().min(1).max(200) });
export type CreateCreativeVariant = z.infer<typeof CreateCreativeVariant>;
export interface CreativeVariant {
  id: string;
  sourceVersionId: string;
  title: string;
  state: "queued" | "working" | "done" | "failed" | "cancelled";
  artifactId: string | null;
  errorCode: "access" | "integrity" | "storage" | "expired" | null;
  createdAt: string;
  finishedAt: string | null;
}
