"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n";

/**
 * A link from a part of a screen to its guide in the help (ADR 0274): `to` is a page of a handbook,
 * or a page and one of its headings ("integrations/ai"). apps/web/src/help/load.test.ts checks both exist.
 */
export function MoreHelp({ to, className = "mt-1" }: { to: string; className?: string }) {
  const { t } = useI18n();
  return (
    <p className={className}>
      <Link href={`/help#${to}`} className="text-sm font-medium text-brand-600 hover:underline dark:text-sky-300">
        {t("help.guide")} →
      </Link>
    </p>
  );
}
