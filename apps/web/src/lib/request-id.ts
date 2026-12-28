/**
 * The id nginx gives a page's request (X-Request-Id, the portal's ADR 0667), passed on to the API when the web app's
 * server asks it for something while making the page: the API's lines for that call name the same id. A malformed
 * one is left out; the API then makes its own.
 */

/** The header the id travels in. */
export const REQUEST_ID_HEADER = "x-request-id";

const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$/;

/** The page request's id as a header for a call to the API, or no header when it has none or a malformed one. */
export function requestIdHeader(incoming: { get(name: string): string | null }): Record<string, string> {
  const id = incoming.get(REQUEST_ID_HEADER);
  return id && REQUEST_ID.test(id) ? { [REQUEST_ID_HEADER]: id } : {};
}
