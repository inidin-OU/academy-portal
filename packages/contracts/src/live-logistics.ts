import { z } from "zod";
export const SaveLiveResource = z.object({
  kind: z.enum(["room", "equipment"]),
  name: z.string().trim().min(1).max(120),
  location: z.string().trim().max(500).default(""),
  capacity: z.number().int().min(1).max(100000).nullable().default(null),
  active: z.boolean().default(true),
});
export type SaveLiveResource = z.infer<typeof SaveLiveResource>;
export interface LiveResource extends SaveLiveResource {
  id: string;
}
export interface LiveResourceCalendar {
  truncated: boolean;
  resources: LiveResource[];
  bookings: {
    sessionId: string;
    title: string;
    start: string;
    end: string;
    resourceIds: string[];
    hostName: string;
    status: string;
  }[];
}
export interface LiveWaitlistEntry {
  id: string;
  state: "waiting" | "offered" | "promoted" | "cancelled" | "expired";
  position: number | null;
  queuedAt: string;
  offeredUntil: string | null;
}
export interface LiveWaitlistView {
  entry: LiveWaitlistEntry | null;
  registered: boolean;
  enabled: boolean;
}
export interface MyLiveWaitlistEntry extends LiveWaitlistView {
  sessionId: string;
  title: string;
  start: string;
  priceCents: number | null;
  currency: string;
}
export interface LiveWaitlistManagement {
  entries: (LiveWaitlistEntry & { userId: string; name: string; email: string })[];
}
