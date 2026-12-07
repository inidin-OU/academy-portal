import type { Metadata } from "next";
import type { PublicCourseDetail } from "@academy/contracts";
import { fetchPublic, hiddenMetadata, publicMetadata } from "@/lib/public-metadata";
import { PublicCoursePage } from "./course-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}): Promise<Metadata> {
  const { slug, id } = await params;
  const found = await fetchPublic<PublicCourseDetail>(
    `/v1/public/orgs/${encodeURIComponent(decodeURIComponent(slug))}/courses/${encodeURIComponent(id)}`,
  );
  if (!found) return hiddenMetadata();
  const course = found.data;
  return publicMetadata({
    title: `${course.title} · ${course.organisation.name}`,
    description: course.summary,
    image: course.coverUrl ?? course.organisation.logoUrl,
    api: found.api,
  });
}

export default function Page() {
  return <PublicCoursePage />;
}
