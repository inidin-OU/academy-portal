// The handbooks for operators and developers come from the repository's own docs (ADR 0274): those
// files stay where they are, the source for readers of the repository, and the build copies them in
// (scripts/copy-repo-docs.mjs). English only; the German site shows the English pages.

/** The repository's web address, for links to its files (ADRs, examples, code). */
export const REPOSITORY = (process.env.DOCS_SOURCE_URL || "https://github.com/inidin-OU/academy-portal").replace(
  /\/$/,
  "",
);

/**
 * The other repositories whose docs the site shows from a snapshot (apps/docs/snapshots/<from>, made by
 * scripts/sync-console-docs.mjs): the admin console (its install guide, settings and the platform
 * handbook) and the lab node. Their web addresses, for links to their files.
 */
export const OTHER_REPOSITORIES = {
  console: (process.env.DOCS_CONSOLE_SOURCE_URL || "https://github.com/inidin-OU/academy-admin").replace(/\/$/, ""),
  "lab-node": (process.env.DOCS_LAB_NODE_SOURCE_URL || "https://github.com/inidin-OU/academy-lab-node").replace(
    /\/$/,
    "",
  ),
};

/** A file of a repository on the web (this one unless `from` names another): GitHub's and Gitea's address for a file on main. */
export const sourceUrl = (path, from) => {
  const repository = from ? OTHER_REPOSITORIES[from] : REPOSITORY;
  return `${repository}/${/\/\/github\.com\//.test(repository) ? "blob" : "src/branch"}/main/${path}`;
};

/** The console's platform handbook in the snapshot: the handbook "Administer the server" (scripts/copy-repo-docs.mjs). */
export const CONSOLE_HANDBOOK = "docs/handbooks/platform/en";

/**
 * In handbook order; slug is the page's address within its handbook, label its short name in the sidebar,
 * `from` the other repository a page comes from (its path in that repository; the copy is in the snapshot).
 */
export const REPO_DOCS = [
  { handbook: "operate", file: "docs/operate/planning.md", slug: "planning", label: "Plan the servers" },
  { handbook: "operate", file: "docs/operate/database.md", slug: "database", label: "Prepare the database" },
  {
    handbook: "operate",
    from: "console",
    file: "docs/install.md",
    slug: "console-install",
    label: "Install the console",
  },
  { handbook: "operate", file: "docs/install.md", slug: "install", label: "Install the portal" },
  { handbook: "operate", file: "docs/operate/lab-nodes.md", slug: "lab-nodes", label: "Add a lab node" },
  { handbook: "operate", from: "lab-node", file: "README.md", slug: "lab-node", label: "Lab node repository" },
  { handbook: "operate", file: "docs/operate/media-servers.md", slug: "media-servers", label: "Media, TURN and relay" },
  { handbook: "operate", file: "docs/rtc-servers.md", slug: "rtc-servers", label: "Media servers in depth" },
  { handbook: "operate", file: "docs/operate/updates.md", slug: "updates", label: "Update" },
  { handbook: "operate", file: "docs/backups.md", slug: "backups", label: "Backups and restore" },
  { handbook: "operate", file: "docs/operate/monitoring.md", slug: "monitoring", label: "Monitoring and logs" },
  { handbook: "operate", from: "console", file: "docs/host-probe.md", slug: "host-probe", label: "Host probe" },
  { handbook: "operate", file: "docs/operate/moving.md", slug: "moving", label: "Move an installation" },
  {
    handbook: "operate",
    from: "console",
    file: "docs/answers-by-email.md",
    slug: "answers-by-email",
    label: "Answers by email",
  },
  { handbook: "operate", file: "docs/operate/troubleshooting.md", slug: "troubleshooting", label: "Troubleshooting" },
  { handbook: "operate", file: "docs/deploy.md", slug: "deploy", label: "Services and modules" },
  { handbook: "operate", file: "docs/configuration.md", slug: "configuration", label: "Configuration" },
  {
    handbook: "operate",
    from: "console",
    file: "docs/configuration.md",
    slug: "console-configuration",
    label: "Console settings",
  },
  { handbook: "operate", file: "docs/relay-nodes.md", slug: "relay-nodes", label: "Relay nodes" },
  { handbook: "operate", file: "docs/retention.md", slug: "retention", label: "Retention" },
  { handbook: "operate", file: "docs/mascot.md", slug: "mascot", label: "Mascot" },
  { handbook: "develop", file: "docs/developers/quickstart.md", slug: "quickstart", label: "Quickstart" },
  {
    handbook: "develop",
    file: "docs/developers/authentication.md",
    slug: "authentication",
    label: "Authentication and scopes",
  },
  {
    handbook: "develop",
    file: "docs/developers/api-conventions.md",
    slug: "api-conventions",
    label: "API conventions",
  },
  { handbook: "develop", file: "docs/integrations/api-v1.md", slug: "automation-api", label: "Automation API" },
  { handbook: "develop", file: "docs/integrations/automation.md", slug: "automation-flows", label: "Automation flows" },
  { handbook: "develop", file: "docs/integrations/n8n.md", slug: "n8n", label: "n8n node" },
  { handbook: "develop", file: "docs/webhooks.md", slug: "webhooks", label: "Webhooks" },
  { handbook: "develop", file: "docs/mcp.md", slug: "mcp", label: "MCP" },
  { handbook: "develop", file: "docs/mcp-tools.md", slug: "mcp-tools", label: "MCP tools" },
  { handbook: "develop", file: "docs/learning-app.md", slug: "learning-app", label: "Learning app" },
  { handbook: "develop", file: "docs/learning-standards.md", slug: "learning-standards", label: "Learning standards" },
  { handbook: "develop", file: "docs/developers/sso-scim.md", slug: "sso-scim", label: "SSO and SCIM" },
  {
    handbook: "develop",
    file: "docs/developers/integrations-workplace.md",
    slug: "workplace",
    label: "HR, Teams, Slack, calendars",
  },
  {
    handbook: "develop",
    file: "docs/developers/knowledge-and-data.md",
    slug: "knowledge-and-data",
    label: "Knowledge and data export",
  },
  { handbook: "develop", file: "docs/connector-sdk.md", slug: "connector-sdk", label: "Building a connector" },
  { handbook: "develop", file: "docs/connector-api.md", slug: "connector-protocol", label: "Connector protocol" },
  { handbook: "develop", file: "docs/open-source.md", slug: "open-source", label: "The open-source projects" },
  { handbook: "develop", file: "docs/developers/self-hosting.md", slug: "self-hosting", label: "Self-hosting" },
  { handbook: "develop", file: "docs/architecture.md", slug: "architecture", label: "Architecture" },
  { handbook: "develop", file: "docs/development.md", slug: "development", label: "Local development" },
  { handbook: "develop", file: "CONTRIBUTING.md", slug: "contributing", label: "Contributing" },
  { handbook: "develop", file: "SECURITY.md", slug: "security", label: "Security policy" },
  {
    handbook: "develop",
    file: "docs/developers/security-and-support.md",
    slug: "security-and-support",
    label: "Security and support",
  },
  { handbook: "develop", file: "docs/changelog.md", slug: "changelog", label: "Changelog" },
  { handbook: "develop", file: "docs/platform-jobs.md", slug: "platform-jobs", label: "Platform jobs" },
  { handbook: "develop", file: "docs/database-consumers.md", slug: "database-consumers", label: "Database consumers" },
];
