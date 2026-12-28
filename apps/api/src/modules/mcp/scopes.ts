import type { OAuthScope } from "@academy/contracts";
import { TOOLS, type ToolSpec } from "./tools.js";
import { toolsetOfTool, type Toolset } from "./toolsets.js";
import { routeKey } from "./coverage.js";

/**
 * Which OAuth scope a tool needs (ADR 0341). "mcp" is everything the person may do. The narrower
 * scopes cover what every learner may do in the portal (tools of the areas learning, Creative Space
 * and exchange that need nothing more than the permission "learn"), split into reading, learning
 * (writing), messages and purchases. Teaching, people, administration and finances, and every tool
 * that needs more than "learn", need "mcp". The person's roles still decide on top of the scope:
 * a scope never gives more than they may do.
 */

/** The areas a learner works in. */
const LEARNER_AREAS: ReadonlySet<Toolset> = new Set(["learn", "creative", "exchange"]);

/** Reached with "learn" but a manager's work, not a learner's: only with "mcp". */
const MANAGING = /^\w+ \/v1\/(reports|my-team)(\/|$)/;

/** One's own messages: conversations with other people and with the platform team. */
const MESSAGES = /^\w+ \/v1\/(inbox|platform-messages)(\/|$)/;

/**
 * Buying and what belongs to it: prices, payment options, starting a checkout or an order on
 * invoice, vouchers, one's purchases and subscriptions, their invoices and cancelling them.
 */
const PURCHASE = [
  /^GET \/v1\/(pricing|premium|payments\/options)$/,
  /^POST \/v1\/premium\/(checkout|cancel|portal|resume|sync|voucher)$/,
  /^POST \/v1\/(courses|course-offers|live-sessions|mentoring\/packages)\/\{\}\/(checkout|invoice)$/,
  /^POST \/v1\/mentoring\/packages\/\{\}\/take$/,
  /^GET \/v1\/mentoring\/orders\/\{\}$/,
  /^(GET|POST) \/v1\/companion\/orders$/,
  /^GET \/v1\/companion\/offer$/,
  /^(GET|POST) \/v1\/me\/kit-orders$/,
  /^POST \/v1\/me\/kit-orders\/\{\}\/cancel$/,
  /^GET \/v1\/me\/(course-offers|course-requests|purchases|vouchers)$/,
  /^GET \/v1\/me\/purchases\/\{\}\/document$/,
  /^POST \/v1\/me\/course-offers\/\{\}\/(billing|cancel|refresh|voucher)$/,
  // A course's features and points from a voucher (ADR 0437).
  /^(GET|POST) \/v1\/me\/courses\/\{\}\/features$/,
  /^POST \/v1\/me\/points\/voucher$/,
];

/**
 * Routes without a tool that the learning app uses as the learners' frontend (ADR 0344): speaking and
 * listening through our servers, and the companion's streamed answers. An agent never reaches them
 * (they need a session of the app's own client on the REST API).
 */
const APP_ROUTES: readonly { match: RegExp; scope: OAuthScope }[] = [
  { match: /^(GET|POST) \/v1\/me\/dictation$|^PUT \/v1\/me\/dictation\/settings$/, scope: "voice" },
  { match: /^(GET|POST) \/v1\/me\/read-aloud$/, scope: "voice" },
  { match: /^POST \/v1\/me\/(voice\/(realtime-recognition|usage)|pronunciation)$/, scope: "voice" },
  { match: /^POST \/v1\/mentor\/(speech|conversations\/\{\}\/(voice-agent(\/turns)?|voice\/stop))$/, scope: "voice" },
  { match: /^(GET \/v1\/me\/recordings\/(settings|\{\}\/audio)|PUT \/v1\/me\/recordings\/settings)$/, scope: "voice" },
  {
    match: /^POST \/v1\/learning-objects\/\{\}\/(questions\/\{\}\/audio|speaking-feedback|recordings)$/,
    scope: "voice",
  },
  // Hearing a language course's question and one's own recordings again.
  { match: /^GET \/v1\/learning-objects\/\{\}\/(questions\/\{\}\/audio|recordings)$/, scope: "voice" },
  // Who transcribes and the privacy notice in force, for the app's notice before the microphone.
  { match: /^GET \/v1\/me\/speech-recognition$/, scope: "voice" },
  // The notice before the microphone, with its versions and limits (ADR 0435).
  { match: /^GET \/v1\/me\/voice-notice$/, scope: "voice" },
  { match: /^GET \/v1\/me\/privacy-notice$/, scope: "learn:read" },
  // Listening to a course (ADR 0438): an episode's file and how far it was heard.
  { match: /^GET \/v1\/me\/courses\/\{\}\/audio\/\{\}\/\{\}$/, scope: "learn:read" },
  { match: /^PUT \/v1\/me\/courses\/\{\}\/audio\/progress$/, scope: "learn:write" },
  // How far a film was watched (the web app's player reports the same).
  { match: /^PUT \/v1\/learning-objects\/\{\}\/watch$/, scope: "learn:write" },
  // The language trainer's practice conversations; the placement stays in the portal (ADR 0301).
  { match: /^GET \/v1\/companion\/languages\/\{\}\/sessions$/, scope: "learn:read" },
  { match: /^POST \/v1\/companion\/languages\/\{\}\/sessions$/, scope: "learn:write" },
  {
    match: /^(PATCH \/v1\/companion\/sessions\/\{\}|POST \/v1\/companion\/sessions\/\{\}\/learned)$/,
    scope: "learn:write",
  },
  // The catalog, organisations' pages, the platform's home and help, as the web app shows them signed in; joining is not reading.
  {
    match:
      /^GET \/v1\/public\/(courses|organisations|platform|home|docs|maintenance|operator(\/logo)?|orgs\/\{\}(\/(branding|course-offers|courses\/\{\}|events\/\{\}|trainers\/\{\}))?)$/,
    scope: "learn:read",
  },
  // The person's own data rights and choices in their own app (ADR 0379): access, export, objection,
  // restriction, consents, privacy choices; deleting the account stays in the portal.
  { match: /^GET \/v1\/me\/(rights|export|privacy-choices|sensitive-notice)$/, scope: "learn:read" },
  {
    match: /^PUT \/v1\/me\/(rights\/(restriction|profiling)|consents\/\{\}|privacy-choices\/embeds\/\{\})$/,
    scope: "learn:write",
  },
  {
    match: /^POST \/v1\/me\/(data-request|sensitive-notice|privacy-choices\/(voice-notice|notices\/\{\}))$/,
    scope: "learn:write",
  },
  { match: /^PUT \/v1\/companion\/language-evidence$/, scope: "learn:write" },
  { match: /^(GET|PUT) \/v1\/me\/recordings\/settings$|^GET \/v1\/me\/recordings\/\{\}\/audio$/, scope: "voice" },
  // The learning app's policy profile and the tools' facts, signed (ADR 0384); the person's own age group, read only.
  { match: /^GET \/v1\/companion\/(policy-profile|tool-facts)$|^GET \/v1\/me\/age$/, scope: "learn:read" },
  // A paired device registers itself for push wake-ups without Google (ADR 0386).
  { match: /^(GET \/v1\/app\/push\/vapid|(PUT|DELETE) \/v1\/app\/push)$/, scope: "learn:read" },
  // Co-editing a Creative Space text in the app (ADR 0388): the editor socket's ticket and its sync updates.
  { match: /^POST \/v1\/creative\/spaces\/\{\}\/artifacts\/\{\}\/text\/(session|updates)$/, scope: "learn:write" },
  // The learning app's sync relay between the person's devices (ADR 0389): reading and writing ciphertext.
  { match: /^GET \/v1\/app\/sync(\/(ops|ops\/\{\}\/\{\}|snapshot|envelopes))?$/, scope: "learn:read" },
  {
    match:
      /^((POST|DELETE) \/v1\/app\/sync|PUT \/v1\/app\/sync\/(ops\/\{\}|snapshot)|POST \/v1\/app\/sync\/envelopes|DELETE \/v1\/app\/sync\/envelopes\/\{\})$/,
    scope: "learn:write",
  },
  // The learning app's crash and error reports (ADR 0669): nothing of the person, so the scope every app has.
  { match: /^POST \/v1\/app\/errors$/, scope: "learn:read" },
  // The learning app's event stream (ADR 0382).
  { match: /^GET \/v1\/me\/events$/, scope: "learn:read" },
  // The organisations a free learner's device may enter by token exchange (ADR 0381).
  { match: /^GET \/v1\/me\/organisations$/, scope: "learn:read" },
  // One's own external training evidence: its file.
  { match: /^GET \/v1\/external-trainings\/\{\}\/file$/, scope: "learn:read" },
  { match: /^POST \/v1\/mentor\/conversations\/\{\}\/(messages|partner-feedback)$/, scope: "learn:write" },
  // Pictures, films and files of what the learner reads, also for the offline package (ADR 0337).
  // The mascot beside the companion (ADR 0365).
  { match: /^GET \/v1\/mascot(\/files\/\{\}\/\{\})?$/, scope: "learn:read" },
  // The local models the app runs, as a signed catalog, and their files (ADR 0378).
  { match: /^GET \/v1\/companion\/models\/(catalog|\{\}\/files\/\{\})$/, scope: "learn:read" },
  {
    match:
      /^GET \/v1\/(media\/\{\}\/\*|(covers|lesson-pictures|avatars|material-pictures|slide-design-logos)\/\*|(course|live|submission)-files\/\{\}|presentation-files\/\{\}\/\*)$/,
    scope: "learn:read",
  },
];

/**
 * Routes with a tool whose scope is meant for agents, which the person reaches in their own learning
 * app with a narrower one (ADR 0344): the app is the person acting, not an agent acting for them.
 * Checked only for the app's own client; an agent's call through the tool keeps the tool's scope.
 */
const APP_FIRST: readonly { match: RegExp; scope: OAuthScope }[] = [
  // Handing in one's own evidence of an external training; the tool is the administrators' direct entry.
  { match: /^POST \/v1\/external-trainings$/, scope: "learn:write" },
  // The person's own declarations in their app (ADR 0379): starting a placement and
  // answering it, a notice under the Digital Services Act with their own statement of good faith,
  // their own trash, and joining an organisation's free offer (anything with a price stays in the portal).
  {
    match: /^POST \/v1\/companion\/(wishes\/\{\}\/placement|placements\/\{\}\/answers|languages\/\{\}\/placement)$/,
    scope: "learn:write",
  },
  { match: /^POST \/v1\/(content-notices|community\/posts\/\{\}\/report)$/, scope: "learn:write" },
  { match: /^GET \/v1\/me\/trash$/, scope: "learn:read" },
  { match: /^(POST \/v1\/trash\/\{\}\/restore|DELETE \/v1\/trash\/\{\})$/, scope: "learn:write" },
  { match: /^POST \/v1\/public\/orgs\/\{\}\/join$/, scope: "learn:write" },
  // Content with a runtime of its own in the app's embedded browser (ADR 0383): the launch gives a one-time
  // ticket for the content host's own cookie, never a web session; the app's frame commits SCORM attempts.
  {
    match: /^POST \/v1\/learning-objects\/\{\}\/(scorm|external\/package|external\/lti)\/launch$/,
    scope: "learn:write",
  },
  { match: /^PUT \/v1\/scorm\/attempts\/\{\}$/, scope: "learn:write" },
  // The live room and mentoring calls, native in the app through our relay (ADR 0383).
  { match: /^POST \/v1\/live-sessions\/\{\}\/(join|media-token|attendance\/heartbeat)$/, scope: "voice" },
  { match: /^(GET|PUT|POST) \/v1\/live-sessions\/\{\}\/board$/, scope: "learn:write" },
  { match: /^(GET|PUT) \/v1\/live-sessions\/\{\}\/recording-consents?$/, scope: "voice" },
  { match: /^POST \/v1\/mentoring\/workspaces\/\{\}\/call(\/decline)?$/, scope: "voice" },
];

const reads = (method: string) => method === "GET" || method === "HEAD";

/** The scope a route needs, by its key ("GET /v1/courses/{}") and whether every learner may use it. */
export function scopeOfRoute(key: string, area: Toolset, forLearners: boolean): OAuthScope {
  if (!forLearners || !LEARNER_AREAS.has(area) || MANAGING.test(key)) return "mcp";
  if (PURCHASE.some((rule) => rule.test(key))) return "purchase";
  if (MESSAGES.test(key)) return "messages";
  return reads(key.split(" ")[0]!) ? "learn:read" : "learn:write";
}

/** The scope a tool needs. Tools answered here (descriptions, formats) only read. */
export function scopeOfTool(tool: ToolSpec): OAuthScope {
  if (tool.local) return "learn:read";
  const permissions = typeof tool.permission === "string" ? [tool.permission] : tool.permission;
  return scopeOfRoute(routeKey(tool.method, tool.path), toolsetOfTool(tool), permissions.includes("learn"));
}

/** Whether a token with these scopes may use what needs `needed`. No scopes: a personal token, everything. */
export const scopesAllow = (scopes: readonly OAuthScope[] | undefined, needed: OAuthScope) =>
  !scopes || scopes.includes("mcp") || scopes.includes(needed);

let byRoute: Map<string, OAuthScope> | undefined;
/**
 * The scope an HTTP request needs, by its route: the scope of the tool that stands for it, "mcp"
 * for a route without a tool. The API checks it on every request of a session that carries scopes
 * (one minted for an MCP call), so a route is never reached with less than its tool needs.
 */
export function scopeOfRequest(method: string, routeUrl: string, client: "app" | "agent" = "agent"): OAuthScope {
  if (client === "app") {
    const own = APP_FIRST.find((r) => r.match.test(routeKey(method === "HEAD" ? "GET" : method, routeUrl)));
    if (own) return own.scope;
  }
  if (!byRoute) {
    byRoute = new Map(
      [...TOOLS.values()].filter((t) => !t.local).map((t) => [routeKey(t.method, t.path), scopeOfTool(t)]),
    );
  }
  const key = routeKey(method === "HEAD" ? "GET" : method, routeUrl);
  return byRoute.get(key) ?? APP_ROUTES.find((r) => r.match.test(key))?.scope ?? "mcp";
}
