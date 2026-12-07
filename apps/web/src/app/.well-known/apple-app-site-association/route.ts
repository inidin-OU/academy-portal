import { appLinks, linksResponse, noLinks } from "@/lib/app-links";

/** iOS universal links: only the learning app named by the installation opens the sign-in's answer (ADR 0343). */
export async function GET() {
  const links = await appLinks();
  return links?.apple.applinks.details.length ? linksResponse(links.apple) : noLinks();
}
