import { appLinks, linksResponse, noLinks } from "@/lib/app-links";

/** Android's Digital Asset Links: only the learning app named by the installation opens the sign-in's answer (ADR 0343). */
export async function GET() {
  const links = await appLinks();
  return links?.android.length ? linksResponse(links.android) : noLinks();
}
