"use client";

/** The connected HR system: its state, authorising it, preview and runs, settings, webhook and disconnecting. */
import type { HrConnectionView } from "@academy/contracts";
import { Badge, Button } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { CopyLine, Explain } from "@/components/steps";
import { HOOK_DOCS } from "./hr-names";
import { HrRuns } from "./hr-runs";
import { HrWebhookDialog } from "./hr-webhook-dialog";
import type { HrConnection, HrForm } from "./use-hr-connection";

/** The buttons: preview, run (the first run confirmed), settings, webhook, disconnect. */
function HrActions({ c, connection }: { c: HrConnection; connection: HrConnectionView }) {
  const { t } = useI18n();
  const { token, busy, preview, run, act, setTouched, setEditing, setHookOpen } = c;
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" disabled={busy} onClick={() => void run("preview")}>
        {t("admin.hr.preview")}
      </Button>
      <Button
        disabled={
          busy ||
          (!connection.confirmedAt &&
            (!preview || preview.revision !== connection.revision || preview.expires <= Date.now()))
        }
        onClick={async () => {
          if (!connection.confirmedAt && !(await askConfirm(t("admin.hr.confirmRun")))) return;
          void run("run");
        }}
      >
        {connection.confirmedAt ? t("admin.hr.runNow") : t("admin.hr.confirmAndRun")}
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          setTouched(false);
          setEditing(true);
        }}
      >
        {t("admin.hr.settings")}
      </Button>
      {HOOK_DOCS[connection.kind] && (
        <Button variant="ghost" onClick={() => setHookOpen(true)}>
          {t("admin.hr.webhook")}
        </Button>
      )}
      <Button
        variant="ghost"
        className="text-red-600"
        onClick={async () => {
          if (!(await askConfirm(t("admin.hr.disconnectConfirm")))) return;
          void act(() => api.hr.remove(token));
        }}
      >
        {t("admin.hr.disconnect")}
      </Button>
    </div>
  );
}

export function HrConnectionStatus({ f, c, connection }: { f: HrForm; c: HrConnection; connection: HrConnectionView }) {
  const { t, relative } = useI18n();
  const { kindName } = f;
  const { token, busy, act, hookOpen, setHookOpen, load, runs, open, setOpen } = c;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">
          {kindName(connection.kind === "file" && connection.file?.layout === "datev" ? "datev" : connection.kind)}
        </span>
        <code className="text-xs text-slate-500">{connection.credentialsHint}</code>
        <Badge tone={connection.confirmedAt ? "green" : "amber"}>
          {connection.confirmedAt ? t("admin.hr.running") : t("admin.hr.notConfirmed")}
        </Badge>
        {!connection.enabled && <Badge>{t("admin.hr.off")}</Badge>}
        {connection.lastSuccessAt && (
          <span className="text-xs text-slate-500">
            {t("admin.hr.lastSuccess", { when: relative(connection.lastSuccessAt) })}
          </span>
        )}
      </div>
      {connection.needsAuthorization && (
        <div className="space-y-2 rounded-md border border-amber-300 p-3 text-sm dark:border-amber-700">
          <Explain text={t("admin.hr.authorizeHint")} />
          {connection.oauthRedirectUrl && <CopyLine value={connection.oauthRedirectUrl} />}
          <Button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                window.location.href = (await api.hr.oauthStart(token)).url;
              })
            }
          >
            {t("admin.hr.authorize")}
          </Button>
        </div>
      )}
      {!connection.confirmedAt && <p className="text-sm text-slate-500">{t("admin.hr.confirmHint")}</p>}
      <HrActions c={c} connection={connection} />
      {connection.webhook.needsSetup && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("admin.hr.hookSetupRequired")}</p>
      )}
      {!!connection.identityUpdatesPending && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {t("admin.hr.identityPending", { count: connection.identityUpdatesPending })}
        </p>
      )}
      {hookOpen && (
        <HrWebhookDialog token={token} connection={connection} onClose={() => setHookOpen(false)} onChanged={load} />
      )}
      <HrRuns token={token} runs={runs} open={open} onOpen={setOpen} />
    </div>
  );
}
