"use client";

/** The HR settings' sign-in: an SFTP server's key to trust, the credentials and private keys. */
import { Button, Field, Input, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { HrConnection, HrForm } from "./use-hr-connection";

/** An SFTP server's key to compare and trust. */
export function HrHostKeyAlert({ f, c }: { f: HrForm; c: HrConnection }) {
  const { t } = useI18n();
  const { hostKey } = f;
  const { busy, save } = c;
  return (
    <>
      {hostKey && (
        <div role="alert" className="space-y-2 rounded-md border border-amber-300 p-3 text-sm dark:border-amber-700">
          <p>{t(hostKey.changed ? "admin.hr.file.hostChanged" : "admin.hr.file.hostUnknown")}</p>
          <code className="block break-all text-xs">{hostKey.fingerprint}</code>
          <Button type="button" disabled={busy} onClick={() => save(null, hostKey.fingerprint)}>
            {t("admin.hr.file.trustKey")}
          </Button>
        </div>
      )}
    </>
  );
}

/** The credentials of the chosen way in, and the private keys of SFTP and SuccessFactors. */
export function HrLoginFields({ f, c }: { f: HrForm; c: HrConnection }) {
  const { t } = useI18n();
  const {
    clientId,
    setClientId,
    clientSecret,
    setClientSecret,
    kind,
    file,
    privateKey,
    setPrivateKey,
    needsLogin,
    credentialKey,
  } = f;
  const { connection } = c;
  return (
    <>
      {needsLogin && (
        <div className="grid gap-3 sm:grid-cols-2">
          {credentialKey !== "bearer" && credentialKey !== "rest_header" && credentialKey !== "factorial" && (
            <Field label={t(`admin.hr.credentials.${credentialKey}.id`)}>
              <Input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                required={!connection || connection.kind !== kind}
                autoComplete="off"
              />
            </Field>
          )}
          <Field
            label={t(`admin.hr.credentials.${credentialKey}.secret`)}
            hint={
              connection && connection.kind === kind
                ? t("admin.hr.keepSecret", { hint: connection.credentialsHint })
                : undefined
            }
          >
            <Input
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              required={(!connection || connection.kind !== kind) && (kind === "successfactors" || !privateKey.trim())}
              autoComplete="off"
            />
          </Field>
        </div>
      )}
      {kind === "file" && file.transport === "sftp" && (
        <Field label={t("admin.hr.file.privateKey")} hint={t("admin.hr.file.privateKeyHint")}>
          <Textarea
            rows={3}
            value={privateKey}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setPrivateKey(e.target.value)}
          />
        </Field>
      )}
      {kind === "successfactors" && (
        <Field
          label={t("admin.hr.successfactors.privateKey")}
          hint={
            connection?.kind === "successfactors"
              ? t("admin.hr.successfactors.privateKeyKeep")
              : t("admin.hr.successfactors.privateKeyHint")
          }
        >
          <Textarea
            rows={3}
            value={privateKey}
            spellCheck={false}
            autoComplete="off"
            required={connection?.kind !== "successfactors"}
            onChange={(e) => setPrivateKey(e.target.value)}
          />
        </Field>
      )}
    </>
  );
}
