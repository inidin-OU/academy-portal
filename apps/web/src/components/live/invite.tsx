"use client";

import { useState } from "react";
import type { LiveSessionManagement } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button, Input } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";

/** A session's invite link: on the organisation's page for it, with the invite code. Null until both are known. */
export const inviteLinkOf = (slug: string | null, sessionId: string, code: string | null | undefined) =>
  slug && code ? `${window.location.origin}/o/${encodeURIComponent(slug)}/events/${sessionId}?invite=${code}` : null;

/** The invite link with its hint and a copy button; `onRenew` adds "Make a new link". */
export function InviteLink({ link, onRenew }: { link: string | null; onRenew?: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">{t("live.manage.inviteHint")}</p>
      <div className="flex gap-2">
        <Input
          readOnly
          value={link ?? ""}
          aria-label={t("live.manage.inviteLink")}
          onFocus={(e) => e.target.select()}
        />
        <Button type="button" variant="secondary" disabled={!link} onClick={() => void copy()}>
          {copied ? t("live.manage.copied") : t("live.manage.copy")}
        </Button>
      </div>
      {onRenew && (
        <button type="button" onClick={onRenew} className="text-xs text-slate-500 hover:underline">
          {t("live.manage.renew")}
        </button>
      )}
    </div>
  );
}

/** "Share": the invite link in a small window instead of a card beside the page. */
export function ShareInvite({ link }: { link: string | null }) {
  const { t } = useI18n();
  const share = useDialog();
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => share.show()}>
        {t("live.details.share")}
      </Button>
      <FormDialog {...share.props} size="sm" title={t("live.manage.inviteLink")}>
        <InviteLink link={link} />
      </FormDialog>
    </>
  );
}

/** Who registered, with their email and when; `capacity` adds the places beside the count. */
export function RegistrationList({
  registrations,
  capacity,
}: {
  registrations: LiveSessionManagement["registrations"];
  capacity?: number | null;
}) {
  const { t, dateTime } = useI18n();
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">
        {t("live.manage.registrations", { count: registrations.length })}
        {capacity != null && ` · ${t("live.manage.capacity", { count: capacity })}`}
      </h3>
      {registrations.length > 0 && (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-sm dark:divide-slate-800">
          {registrations.map((r) => (
            <li key={r.userId} className="flex flex-wrap justify-between gap-x-3 py-1.5">
              <span className="min-w-0 truncate">
                {r.name} <span className="text-slate-500">· {r.email}</span>
              </span>
              <span className="shrink-0 text-xs text-slate-500">{dateTime(r.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
