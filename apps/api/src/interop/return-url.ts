/**
 * Where an LMS may send the learner back to (cmi5 `returnURL`, LTI `deep_link_return_url`): a web
 * address and nothing else. The web app navigates there or posts a form to it, so a `javascript:` or
 * `data:` address would run on the app's origin. Plain http only outside
 * production, for a local LMS.
 */
export function webReturnUrl(value: unknown, env: "development" | "test" | "production"): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === "https:" || (url.protocol === "http:" && env !== "production")) return url.href;
  return null;
}
