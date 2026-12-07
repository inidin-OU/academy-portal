import { z } from "zod";
import type { DeliveryChannel } from "./slack";

/** Admin → Integrations → Microsoft Teams (ADR 0072): the Teams app made from the organisation's Entra app. */
export interface TeamsAppView {
  /** Microsoft sign-in connections the app can use (Entra apps of this organisation). */
  connections: { id: string; name: string; clientId: string }[];
  setup: {
    connectionId: string;
    appId: string;
    activity: boolean;
    /** The knowledge bot as a personal chat (ADR 0090). */
    bot: boolean;
    version: number;
    updatedAt: string;
    /**
     * The package that was downloaded names another web host than the portal's now (the portal
     * moved): download it again and upload it in the Teams admin centre.
     */
    packageOutdated: boolean;
    /** The downloaded package has older texts than the academy's now (e.g. the AI notice): download it again and upload it as an update. */
    packageRevised: boolean;
  } | null;
  /** What the Entra app must expose for Teams sign-in: the Application ID URI and its scope. */
  applicationIdUri: string | null;
  scope: string | null;
  /** The bot's messaging endpoint, to enter in the Azure Bot. */
  botEndpoint: string;
}
export const SaveTeamsAppRequest = z
  .object({ connectionId: z.uuid(), activity: z.boolean().default(false), bot: z.boolean().default(false) })
  .strict();
export type SaveTeamsAppRequest = z.input<typeof SaveTeamsAppRequest>;
/** The Teams tab trades the token Teams gives it for an academy session. */
export const TeamsSessionRequest = z.object({ token: z.string().min(20).max(20000) }).strict();

/** The organisation's default way to tell people, and which ways are set up. */
export interface DeliveryOverview {
  defaultChannel: DeliveryChannel;
  available: DeliveryChannel[];
}
