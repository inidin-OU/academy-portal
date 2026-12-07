"use client";
import { useState, type FormEvent } from "react";
import type { SsoConnectionView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { CopyValue } from "./admin";
import { Explain } from "@/components/steps";

type Fields = { samlMetadata: string; samlEmailAttribute: string; samlNameAttribute: string };
export function SamlFields({
  value,
  onChange,
  required = true,
}: {
  value: Fields;
  onChange: (next: Partial<Fields>) => void;
  required?: boolean;
}) {
  const { t } = useI18n();
  const [fileError, setFileError] = useState(false);
  return (
    <>
      <div className="space-y-2 sm:col-span-2">
        <Field label={t("saml.metadata")} hint={t("saml.metadataHint")}>
          <Textarea
            required={required}
            rows={7}
            maxLength={131072}
            value={value.samlMetadata}
            onChange={(e) => {
              onChange({ samlMetadata: e.target.value });
              setFileError(false);
            }}
          />
        </Field>
        <Field label={t("saml.upload")}>
          <Input
            type="file"
            accept=".xml,application/xml,text/xml"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 131072) {
                setFileError(true);
                return;
              }
              void file
                .text()
                .then((samlMetadata) => {
                  onChange({ samlMetadata });
                  setFileError(false);
                })
                .catch(() => setFileError(true));
            }}
          />
        </Field>
        {fileError && (
          <p role="alert" className="text-sm text-red-600">
            {t("saml.fileError")}
          </p>
        )}
      </div>
      <Field label={t("saml.emailAttribute")} hint={t("saml.attributeHint")}>
        <Input
          required
          value={value.samlEmailAttribute}
          onChange={(e) => onChange({ samlEmailAttribute: e.target.value })}
        />
      </Field>
      <Field label={t("saml.nameAttribute")}>
        <Input
          required
          value={value.samlNameAttribute}
          onChange={(e) => onChange({ samlNameAttribute: e.target.value })}
        />
      </Field>
    </>
  );
}
export function SamlConnection({
  token,
  connection: c,
  onChange,
  run,
}: {
  token: string;
  connection: SsoConnectionView;
  onChange: (c: SsoConnectionView) => void;
  run: (fn: () => Promise<string | void>) => Promise<void>;
}) {
  const { t, date } = useI18n();
  const [editing, setEditing] = useState(false),
    [rotate, setRotate] = useState(false);
  const [fields, setFields] = useState<Fields>({
    samlMetadata: "",
    samlEmailAttribute: c.saml?.emailAttribute ?? "email",
    samlNameAttribute: c.saml?.nameAttribute ?? "displayName",
  });
  if (!c.saml) return null;
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      onChange(
        (
          await api.sso.update(token, c.id, {
            ...(fields.samlMetadata ? { samlMetadata: fields.samlMetadata } : {}),
            samlEmailAttribute: fields.samlEmailAttribute,
            samlNameAttribute: fields.samlNameAttribute,
          })
        ).connection,
      );
      setEditing(false);
      return t("saml.saved");
    });
  };
  return (
    <div className="space-y-3">
      <Explain text={t("saml.setupHint")} />
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
        <dt>{t("saml.idpIssuer")}</dt>
        <dd className="break-all">{c.issuer}</dd>
        <dt>{t("saml.entityId")}</dt>
        <dd className="min-w-0">
          <CopyValue value={c.clientId} />
        </dd>
        <dt>{t("saml.acs")}</dt>
        <dd className="min-w-0">
          <CopyValue value={c.saml.acsUrl} />
        </dd>
        <dt>{t("saml.spMetadata")}</dt>
        <dd className="min-w-0">
          <CopyValue value={c.saml.metadataUrl} />
          <a className="text-blue-600 underline" href={c.saml.metadataUrl} target="_blank" rel="noreferrer">
            {t("saml.openMetadata")}
          </a>
        </dd>
        <dt>{t("saml.spExpiry")}</dt>
        <dd>{date(c.saml.spCertificateValidUntil)}</dd>
        {c.saml.metadataValidUntil && (
          <>
            <dt>{t("saml.metadataExpiry")}</dt>
            <dd>{date(c.saml.metadataValidUntil)}</dd>
          </>
        )}
      </dl>
      <div className="space-y-2">
        <h4 className="font-medium">{t("saml.certificates")}</h4>
        {c.saml.signingCertificates.map((cert) => (
          <p key={cert.fingerprint} className="break-all text-xs">
            {cert.fingerprint}
            <br />
            {date(cert.validFrom)} – {date(cert.validUntil)}
          </p>
        ))}
      </div>
      {editing ? (
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <SamlFields value={fields} onChange={(next) => setFields((f) => ({ ...f, ...next }))} required={false} />
          <p className="text-sm sm:col-span-2">{t("saml.retest")}</p>
          <Button type="submit">{t("common.save")}</Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            {t("common.cancel")}
          </Button>
        </form>
      ) : (
        <Button
          variant="secondary"
          onClick={() => {
            setFields({
              samlMetadata: "",
              samlEmailAttribute: c.saml!.emailAttribute,
              samlNameAttribute: c.saml!.nameAttribute,
            });
            setEditing(true);
          }}
        >
          {t("saml.edit")}
        </Button>
      )}
      <div className="space-y-2 border-t pt-3">
        {rotate ? (
          <>
            <p className="text-sm">{t("saml.rotateWarning")}</p>
            <Button
              onClick={() =>
                void run(async () => {
                  onChange((await api.sso.update(token, c.id, { rotateSamlKey: true })).connection);
                  setRotate(false);
                  return t("saml.saved");
                })
              }
            >
              {t("saml.confirmRotate")}
            </Button>
            <Button variant="ghost" onClick={() => setRotate(false)}>
              {t("common.cancel")}
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={() => setRotate(true)}>
            {t("saml.rotate")}
          </Button>
        )}
      </div>
    </div>
  );
}
