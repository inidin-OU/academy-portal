"use client";

import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { MoreHelp } from "@/components/more-help";
import { FormDialog } from "@/components/form-dialog";
import { defaults } from "@/components/hr/connection-model";
import { HrFieldMappings, HrOwnedFields } from "@/components/hr/connection-field-settings";
import { HrHostKeyAlert, HrLoginFields } from "@/components/hr/connection-login-fields";
import { HrScheduleFields } from "@/components/hr/connection-schedule";
import {
  HrConnectorFields,
  HrFileFields,
  HrRestFields,
  HrSystemFields,
} from "@/components/hr/connection-source-fields";
import { HrConnectionStatus } from "@/components/hr/connection-status";
import { useHrConnection, useHrForm, type HrConnection, type HrForm } from "@/components/hr/use-hr-connection";

/** The settings form, in three steps: access, fields, schedule. */
function HrSettingsForm({ f, c }: { f: HrForm; c: HrConnection }) {
  return (
    <form className="space-y-3" onSubmit={(e) => c.save(e)} onChange={() => c.setTouched(true)}>
      <HrSystemFields f={f} />
      <HrFileFields f={f} />
      <HrRestFields f={f} />
      <HrConnectorFields f={f} c={c} />
      <HrHostKeyAlert f={f} c={c} />
      <HrLoginFields f={f} c={c} />
      <HrOwnedFields f={f} />
      <HrFieldMappings f={f} c={c} />
      <HrScheduleFields f={f} c={c} />
    </form>
  );
}

/**
 * The organisation's HR system as the source of its people (ADR 0039, 0060): connect Personio or a
 * self-hosted open-source system, preview
 * what a run would change, confirm with the first run, then daily runs and runs from its webhooks.
 */
export function HrConnectionPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const f = useHrForm();
  const c = useHrConnection(token, f);
  const { connection, editing, setEditing, setTouched, error, touched, notice } = c;
  const { setSettings } = f;
  if (connection === undefined) return null;
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.hr.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.hr.intro")}</p>
        <MoreHelp to="hr-systems" />
      </div>
      {!connection && !editing && (
        <Button
          variant="secondary"
          onClick={async () => {
            // A new connection starts in the organisation's zone (ADR 0535).
            setSettings({ ...defaults, syncTimeZone: (await api.hr.get(token)).organisationTimeZone });
            setTouched(false);
            setEditing(true);
          }}
        >
          {t("admin.hr.connect")}
        </Button>
      )}
      <FormDialog
        open={editing}
        onClose={() => setEditing(false)}
        size="xl"
        title={connection ? t("admin.hr.settings") : t("admin.hr.connect")}
        error={error}
        dirty={touched}
        testId="hr-settings"
      >
        <HrSettingsForm f={f} c={c} />
      </FormDialog>
      {connection && <HrConnectionStatus f={f} c={c} connection={connection} />}
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
