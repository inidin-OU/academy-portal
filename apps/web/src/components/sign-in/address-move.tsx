"use client";

import type { SsoConnectionView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui";
import { CopyValue } from "@/components/admin";

/**
 * What a connection still needs, under its buttons: a test or a proven domain before it can be switched
 * on, and after a move the new addresses to add at the identity provider.
 */
export function ConnectionNotices(props: {
  token: string;
  connection: SsoConnectionView;
  run: (fn: () => Promise<string | void>) => Promise<void>;
}) {
  const { t } = useI18n();
  const c = props.connection;
  return (
    <>
      {!c.active && (
        <p className="text-xs text-slate-500">
          {t(!c.testedAt ? "admin.signIn.needsTest" : "admin.signIn.needsDomain")}
        </p>
      )}
      <SsoAddressMove {...props} />
    </>
  );
}

/**
 * After the platform moved to new host names (ADR 0501): a connection made before keeps sending its old
 * addresses, the ones the organisation's identity provider knows. The administrator adds the new ones
 * there and tests with them; a successful test switches the connection over. At the date shown it
 * switches by itself.
 */
export function SsoAddressMove({
  token,
  connection: c,
  run,
}: {
  token: string;
  connection: SsoConnectionView;
  run: (fn: () => Promise<string | void>) => Promise<void>;
}) {
  const { t, date } = useI18n();
  const move = c.move;
  if (!move) return null;
  const rows = [
    move.redirectUri && { label: t("admin.signIn.redirectUri"), ...move.redirectUri },
    move.entityId && { label: t("admin.signIn.move.entityId"), ...move.entityId },
    move.acsUrl && { label: t("admin.signIn.move.acsUrl"), ...move.acsUrl },
  ].filter((r): r is { label: string; current: string; next: string } => !!r);
  return (
    <div
      role="status"
      className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
      data-testid="sso-address-move"
    >
      <p className="font-semibold">{t("admin.signIn.move.title")}</p>
      <p>{t("admin.signIn.move.intro", { date: date(move.until) })}</p>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[12rem_1fr]">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="font-medium">{r.label}</dt>
            <dd className="min-w-0 space-y-1">
              <span className="block text-xs">{t("admin.signIn.move.next")}</span>
              <CopyValue value={r.next} />
              <span className="block text-xs">{t("admin.signIn.move.current")}</span>
              <code className="block break-all text-xs">{r.current}</code>
            </dd>
          </div>
        ))}
      </dl>
      <Button
        className="px-2 py-1"
        title={t("admin.signIn.move.testHint")}
        onClick={() =>
          void run(async () => window.location.assign((await api.sso.test(token, c.id, { address: "new" })).url))
        }
        data-testid="sso-test-new-address"
      >
        {t("admin.signIn.move.test")}
      </Button>
    </div>
  );
}
