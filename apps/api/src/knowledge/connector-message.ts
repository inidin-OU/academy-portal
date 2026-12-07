/**
 * What a connector said, as people of the organisation may read it: its answer goes to the window of a
 * test, a browse, a live search or a sync (e.g. Microsoft's reason for refusing a sign-in), but a
 * connector's or a provider's message can quote what must not reach a screen: a token, a signed link,
 * an address. So the provider's code and the gist stay; secrets, query strings and e-mail addresses go,
 * and the message is cut to a readable length.
 */

/** The longest message shown; the provider's code and its first sentence fit. */
export const CONNECTOR_MESSAGE_MAX = 200;

const REMOVED = "[removed]";

const RULES: [RegExp, string][] = [
  // An Authorization header's value, with or without the header's name.
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REMOVED}`],
  // A JSON Web Token anywhere (three base64url parts, the first starting with {").
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, REMOVED],
  // A web address keeps its host and path; its query and fragment can carry a signature or a code.
  [/\b(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/gi, "$1"],
  // name=value pairs of secrets outside an address (form bodies, logged settings).
  [
    /\b(access_token|refresh_token|id_token|token|code|client_secret|secret|password|passwd|api[_-]?key|key|sig|signature|sas)=[^\s&"',;]+/gi,
    `$1=${REMOVED}`,
  ],
  // E-mail addresses (a person's sign-in, an owner's address in a provider's message).
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-mail]"],
  // A long opaque string with digits (a key, a signature, a session); ids with dashes such as GUIDs and
  // words or paths without digits stay.
  [/(?=[A-Za-z0-9+_]*\d)[A-Za-z0-9+_]{32,}={0,2}/g, REMOVED],
];

/** The message cleaned of secrets, query strings and e-mail addresses, and cut to CONNECTOR_MESSAGE_MAX. */
export function connectorMessageForPeople(raw: string): string {
  let text = raw.replace(/\s+/g, " ").trim();
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
  return text.length > CONNECTOR_MESSAGE_MAX ? `${text.slice(0, CONNECTOR_MESSAGE_MAX - 1).trimEnd()}…` : text;
}
