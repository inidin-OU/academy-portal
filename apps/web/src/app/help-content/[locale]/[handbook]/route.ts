import { HANDBOOKS, type HandbookId } from "@/help/handbooks";
import { HANDBOOK_LOCALE, loadHandbook } from "@/help/load";

// One handbook as JSON, made when the app is built (the pages are files in the repository,
// apps/docs/src/content/docs; English only, ADR 0274). The help page fetches only the handbooks of the person's roles.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return HANDBOOKS.map((handbook) => ({ locale: HANDBOOK_LOCALE, handbook }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ locale: string; handbook: string }> }) {
  const { handbook } = await params;
  return Response.json(loadHandbook(handbook as HandbookId));
}
