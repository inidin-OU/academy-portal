import { z } from "zod";

/** My account → Calendar (ADR 0091): the personal feed and whether Outlook gets entries directly. */
export interface MyCalendarView {
  /** A feed exists; its address is shown only when it is made. */
  feed: { createdAt: string; lastReadAt: string | null } | null;
  /** The organisation writes appointments straight into this person's Outlook calendar. */
  outlook: boolean;
}
/** Answer to making (or replacing) the feed: the address, shown once. */
export interface CalendarFeedCreated {
  url: string;
  /** The same address as webcal://, for Apple Calendar and others that subscribe from a link. */
  webcal: string;
}

/** Admin → Integrations → Outlook calendar: appointments written with the organisation's Entra app. */
export interface OutlookCalendarView {
  connections: { id: string; name: string }[];
  setup: { connectionId: string; lastError: string | null; lastUsedAt: string | null; updatedAt: string } | null;
  /** The Graph application permission the Entra app needs. */
  permission: string;
}
export const SaveOutlookCalendarRequest = z.object({ connectionId: z.uuid() }).strict();
export type SaveOutlookCalendarRequest = z.input<typeof SaveOutlookCalendarRequest>;
