"use client";
import { useEffect, useState } from "react";
import type { BrandingView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { Explain, Steps } from "@/components/steps";
import { askConfirm } from "@/components/dialogs";
import { FormDialog, useDialog } from "@/components/form-dialog";

type Domain = NonNullable<BrandingView["domain"]>;

/**
 * Admin → Organisation → Profile → Own domain (ADR 0403): the hostname the organisation's portal runs
 * on, its DNS proof and state. "Set domain" opens a window; the records to create stay on the page.
 */
export function OwnDomainPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [domain, setDomain] = useState<Domain | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const adding = useDialog();
  useEffect(() => {
    let live = true;
    api.portal.get(token).then(
      (v) => live && setDomain(v.domain ?? null),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [token, errorText]);

  const act = async (fn: () => Promise<BrandingView>) => {
    setBusy(true);
    setError(null);
    try {
      setDomain((await fn()).domain ?? null);
      window.dispatchEvent(new Event("academy-branding"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{t("branding.domainTitle")}</h2>
          <p className="text-sm text-slate-500">{t("branding.domainHint")}</p>
        </div>
        {domain === null && <Button onClick={() => adding.show()}>{t("branding.setDomain")}</Button>}
      </div>
      {!adding.open && <ErrorText error={error} />}
      {domain === undefined && !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      {domain === null && <p className="text-sm text-slate-500">{t("branding.domainNone")}</p>}
      {domain && (
        <DomainState
          domain={domain}
          busy={busy}
          onVerify={() => void act(() => api.portal.verify(token))}
          onRefresh={() => void act(() => api.portal.get(token))}
          onRemove={async () => {
            if (await askConfirm(t("branding.removeConfirm", { host: domain.hostname })))
              void act(() => api.portal.remove(token));
          }}
        />
      )}
      <SetDomainDialog
        open={adding.open}
        onClose={adding.hide}
        error={error}
        onSave={async (host) => {
          setError(null);
          try {
            setDomain((await api.portal.domain(token, host)).domain ?? null);
            window.dispatchEvent(new Event("academy-branding"));
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      />
    </Card>
  );
}

/** The hostname in a window: one field, saved by "Add domain". */
function SetDomainDialog({
  open,
  onClose,
  error,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  error: string | null;
  onSave: (host: string) => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [host, setHost] = useState("");
  return (
    <FormDialog
      open={open}
      onClose={() => {
        setHost("");
        onClose();
      }}
      title={t("branding.setDomain")}
      intro={t("branding.domainHint")}
      onSubmit={() => onSave(host.trim())}
      submitLabel={t("branding.addDomain")}
      submitDisabled={!host.trim()}
      dirty={!!host.trim()}
      error={error}
      testId="own-domain-dialog"
    >
      <Field label={t("branding.hostname")}>
        <Input placeholder="learn.example.com" value={host} required onChange={(e) => setHost(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** A domain once set: its state, the DNS records to create, and verify / refresh / remove. */
function DomainState({
  domain,
  busy,
  onVerify,
  onRefresh,
  onRemove,
}: {
  domain: Domain;
  busy: boolean;
  onVerify: () => void;
  onRefresh: () => void;
  onRemove: () => void;
}) {
  const { t, maybe, dateTime } = useI18n();
  return (
    <div className="space-y-3" data-testid="own-domain">
      <div className="flex flex-wrap items-center gap-3">
        <strong className="break-all">{domain.hostname}</strong>
        <Badge tone={domain.status === "ready" ? "green" : "amber"}>{t(`branding.states.${domain.status}`)}</Badge>
      </div>
      <p className="text-sm">{t("branding.dnsInstructions")}</p>
      <Steps
        steps={[
          { label: t("branding.txt"), text: "", values: [domain.txtName, domain.txtValue] },
          { label: t("branding.cname"), text: "", values: [domain.hostname, domain.target] },
        ]}
      />
      <Explain text={t("branding.dnsHint")} />
      {domain.error && (
        <p role="status" className="text-sm text-amber-800">
          {maybe("branding.checkErrors." + domain.error) ?? domain.error}
        </p>
      )}
      {domain.checkedAt && (
        <p className="text-xs text-slate-500">
          {t("branding.lastCheck")}: {dateTime(domain.checkedAt)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={onVerify}>
          {t("branding.verify")}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onRefresh}>
          {t("branding.refresh")}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onRemove}>
          {t("branding.remove")}
        </Button>
        {domain.status === "ready" && (
          <a
            className="self-center text-sm text-brand-600 underline"
            href={"https://" + domain.hostname}
            target="_blank"
            rel="noreferrer"
          >
            {t("branding.open")}
          </a>
        )}
      </div>
    </div>
  );
}
