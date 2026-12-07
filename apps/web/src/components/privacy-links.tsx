"use client";

import { useI18n } from "@/lib/i18n";
import { noticeLinks, runBy, usePrivacyNotice, type NoticePurpose, type Responsible } from "@/lib/privacy-notices";

/**
 * The privacy links under a feature's notice (ADR 0312): the organisation's first and labelled
 * where it runs the feature, then the platform's; the platform's alone where it does. `who` left
 * out: the organisation's whenever the session is in one.
 */
export function PrivacyLinks({
  purpose,
  who,
  className = "text-xs",
  linkClassName = "underline",
}: {
  purpose: NoticePurpose;
  who?: Responsible;
  className?: string;
  linkClassName?: string;
}) {
  const i18n = useI18n();
  const view = usePrivacyNotice();
  const { links, note } = noticeLinks(i18n, view, who ?? runBy(view), purpose);
  return (
    <div className={`space-y-1 ${className}`} data-testid="privacy-links">
      {links.map((l) => (
        <p key={l.href + l.label}>
          <a href={l.href} target="_blank" rel="noopener noreferrer" className={linkClassName}>
            {l.label}
          </a>
        </p>
      ))}
      {note && <p>{note}</p>}
    </div>
  );
}
