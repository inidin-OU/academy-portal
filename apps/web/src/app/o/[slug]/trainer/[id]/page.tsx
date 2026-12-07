import type { Metadata } from "next";
import type { PublicTrainerDetail } from "@academy/contracts";
import { fetchPublic, hiddenMetadata, publicMetadata } from "@/lib/public-metadata";
import { PublicTrainerPage } from "./trainer-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}): Promise<Metadata> {
  const { slug, id } = await params;
  const found = await fetchPublic<PublicTrainerDetail>(
    `/v1/public/orgs/${encodeURIComponent(decodeURIComponent(slug))}/trainers/${encodeURIComponent(id)}`,
  );
  if (!found) return hiddenMetadata();
  const trainer = found.data;
  return publicMetadata({
    title: `${trainer.name} · ${trainer.organisation.name}`,
    description: trainer.headline || trainer.bio,
    image: trainer.avatarUrl,
    api: found.api,
  });
}

export default function Page() {
  return <PublicTrainerPage />;
}
