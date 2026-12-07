/** Slack's addresses, with no imports: config.ts reads them, so they stay a leaf. */

/** Where Slack's Web API and its OAuth page live (overridden in tests). */
export interface SlackEndpoints {
  apiUrl: string;
  authorizeUrl: string;
}
export const defaultSlackEndpoints: SlackEndpoints = {
  apiUrl: "https://slack.com/api",
  authorizeUrl: "https://slack.com/oauth/v2/authorize",
};
