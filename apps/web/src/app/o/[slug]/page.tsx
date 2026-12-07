import type { Metadata } from "next";
import type { PublicCatalog } from "@academy/contracts";
import { fetchPublic, hiddenMetadata, publicMetadata } from "@/lib/public-metadata";
import { OrganisationCatalogPage } from "./organisation-page";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const found = await fetchPublic<PublicCatalog>(`/v1/public/orgs/${encodeURIComponent(decodeURIComponent(slug))}`);
  if (!found) return hiddenMetadata();
  const { organisation } = found.data;
  return publicMetadata({
    title: organisation.name,
    description: organisation.tagline || organisation.about,
    image: organisation.logoUrl,
    api: found.api,
  });
}

/** Public page of one organisation: profile, courses and trainers. */
export default function Page() {
  return <OrganisationCatalogPage />;
}
