"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { MoreHelp } from "@/components/more-help";
import { PanelFrame } from "@/components/payments/panel-frame";
import { Badge, buttonClass, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import {
  platformFeatureName,
  platformRequestHref,
  platformRequestTexts,
  type PlatformFeature,
} from "@/lib/platform-features";

/**
 * The link to the ticket. Where the person was goes along with the tab they are on (the address's
 * hash, which changes without a new page), so it is read when they click.
 */
function RequestLink({
  feature,
  className,
  children,
}: {
  feature: PlatformFeature;
  className?: string;
  children: ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  return (
    <Link
      href={platformRequestHref(feature, path)}
      className={className}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        router.push(platformRequestHref(feature, path + window.location.hash));
      }}
    >
      {children}
    </Link>
  );
}

/**
 * A part of the portal the platform hasn't set up yet (its app, provider or switch lives in the
 * console). Instead of hiding the part, it says so and offers a ticket that asks the platform for
 * it, with subject and text filled in. `title` is the part's own heading; `help` its guide.
 * `inline` drops the card, for a part that already sits in one.
 */
export function PlatformNotSetUp({
  feature,
  title,
  help,
  inline = false,
}: {
  feature: PlatformFeature;
  title?: ReactNode;
  help?: string;
  inline?: boolean;
}) {
  const { t } = useI18n();
  const body = (
    <div className="space-y-3" data-testid={`platform-not-set-up-${feature}`}>
      {title && <h2 className="font-semibold">{title}</h2>}
      <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">{platformRequestTexts(t, feature).missing}</p>
      <div className="flex flex-wrap items-center gap-3">
        <RequestLink feature={feature} className={buttonClass("secondary")}>
          {t("tickets.platformSetup.ask")}
        </RequestLink>
        {help && <MoreHelp to={help} className="" />}
      </div>
    </div>
  );
  return inline ? body : <Card>{body}</Card>;
}

/** The same inside a payments panel (Sales → Payments → Marketplace): folded like the others, with its state. */
export function PlatformMissingPanel({
  id,
  feature,
  title,
  help,
}: {
  id: string;
  feature: PlatformFeature;
  title: string;
  help?: string;
}) {
  const { t } = useI18n();
  return (
    <PanelFrame
      id={id}
      testId={`marketplace-${id}-missing`}
      title={title}
      state={<Badge>{t("tickets.platformSetup.badge")}</Badge>}
    >
      <PlatformNotSetUp feature={feature} help={help} inline />
    </PanelFrame>
  );
}

/**
 * One line with a link, for a narrow bar (the presenter's controls): not set up by the platform, ask for it.
 * `help`: the guide, as a second link in the same line.
 */
export function PlatformNotSetUpLine({
  feature,
  className,
  help,
}: {
  feature: PlatformFeature;
  className?: string;
  help?: string;
}) {
  const { t } = useI18n();
  return (
    <span className={className} data-testid={`platform-not-set-up-${feature}`}>
      {t("tickets.platformSetup.short", { name: platformFeatureName(t, feature) })}{" "}
      <RequestLink feature={feature} className="font-medium underline">
        {t("tickets.platformSetup.ask")}
      </RequestLink>
      {help && (
        <>
          {" · "}
          <Link href={`/help#${help}`} className="font-medium underline">
            {t("help.guide")}
          </Link>
        </>
      )}
    </span>
  );
}
