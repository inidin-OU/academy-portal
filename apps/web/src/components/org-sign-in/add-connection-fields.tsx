"use client";

/** The fields of the "add a connection" window; which ones show depends on the provider chosen. */
import { ssoProviders } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Field, Input, Select } from "@/components/ui";
import { SamlFields } from "@/components/saml-sign-in";
import type { SignInForm } from "./shared";

/**
 * Provider and name, then the provider's own fields: the directory ID for Microsoft, the issuer for OpenID Connect,
 * the metadata for SAML, otherwise the client ID, secret and its expiry. The form's state stays with the panel.
 */
export function AddConnectionFields({
  form,
  set,
  onMerge,
}: {
  form: SignInForm;
  set: (k: keyof SignInForm) => (e: { target: { value: string } }) => void;
  onMerge: (next: Partial<SignInForm>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t("admin.signIn.provider")}>
        <Select value={form.provider} onChange={set("provider")}>
          {ssoProviders.map((p) => (
            <option key={p} value={p}>
              {t(`admin.signIn.providers.${p}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("admin.signIn.name")}>
        <Input required value={form.name} onChange={set("name")} placeholder={t("admin.signIn.namePlaceholder")} />
      </Field>
      {form.provider === "microsoft" && (
        <Field label={t("admin.signIn.directoryId")}>
          <Input
            required
            value={form.directoryId}
            onChange={set("directoryId")}
            placeholder="00000000-0000-0000-0000-000000000000"
          />
        </Field>
      )}
      {form.provider === "oidc" && (
        <Field label={t("admin.signIn.issuer")}>
          <Input
            required
            type="url"
            value={form.issuer}
            onChange={set("issuer")}
            placeholder="https://login.example.com"
          />
        </Field>
      )}
      {form.provider === "saml" ? (
        <SamlFields value={form} onChange={onMerge} />
      ) : (
        <>
          <Field label={t("admin.signIn.clientId")}>
            <Input required value={form.clientId} onChange={set("clientId")} />
          </Field>
          <Field label={t("admin.signIn.clientSecret")}>
            <Input
              required
              type="password"
              autoComplete="off"
              value={form.clientSecret}
              onChange={set("clientSecret")}
            />
          </Field>
          <Field label={t("admin.signIn.secretExpiresAt")} hint={t("admin.signIn.secretExpiresAtHint")}>
            <Input type="date" value={form.secretExpiresAt} onChange={set("secretExpiresAt")} />
          </Field>
        </>
      )}
    </div>
  );
}
