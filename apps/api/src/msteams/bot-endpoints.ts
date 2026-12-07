/** Where the Bot Framework lives, for the knowledge bot in Teams (ADR 0090); tests run their own. */
export interface BotFrameworkEndpoints {
  /** The Bot Framework's signing keys for the tokens it sends with each activity. */
  keysUrl: string;
  issuer: string;
  /** Hosts the connector (serviceUrl) may have; the bot's token is sent nowhere else. */
  serviceHosts: string[];
}

export const defaultBotFramework: BotFrameworkEndpoints = {
  keysUrl: "https://login.botframework.com/v1/.well-known/keys",
  issuer: "https://api.botframework.com",
  serviceHosts: ["smba.trafficmanager.net", ".botframework.com", ".botframework.us", ".teams.microsoft.com"],
};
