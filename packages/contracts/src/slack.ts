import { z } from "zod";

/** How a person is told about trainings (ADR 0065): email, a Slack direct message, or Teams. */
export const deliveryChannels = ["email", "slack", "teams"] as const;
export const DeliveryChannel = z.enum(deliveryChannels);
export type DeliveryChannel = z.infer<typeof DeliveryChannel>;

/** An organisation's installation into its Slack workspace. */
export interface SlackInstallView {
  /** The platform has a Slack app to install. */
  available: boolean;
  installed: { teamName: string; installedAt: string } | null;
  defaultChannel: DeliveryChannel;
}
export const SaveDeliveryDefaultRequest = z.object({ defaultChannel: DeliveryChannel }).strict();

/** A person's own choice; null: the organisation's default. */
export const SaveMyDeliveryRequest = z.object({ channel: DeliveryChannel.nullable() }).strict();
export interface MyDeliveryView {
  own: DeliveryChannel | null;
  /** What applies now (a channel that is not set up falls back to email). */
  effective: DeliveryChannel;
  available: DeliveryChannel[];
}
