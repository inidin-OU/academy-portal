"use client";

/** A connection's email domains: each with its proof record, check and remove, and the form to add one. */
import type { FormEvent } from "react";
import type { SsoConnectionView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Input } from "@/components/ui";
import { CopyValue } from "@/components/admin";
import { askConfirm } from "@/components/dialogs";

/**
 * The domains of one connection. Removing a domain asks first. The new domain's text and the save calls belong to
 * the connection, which passes them in.
 */
export function ConnectionDomains({
  token,
  connection: c,
  domain,
  onDomain,
  onAdd,
  apply,
}: {
  token: string;
  connection: SsoConnectionView;
  domain: string;
  onDomain: (domain: string) => void;
  onAdd: (e: FormEvent) => void;
  apply: (fn: () => Promise<{ connection: SsoConnectionView }>, notice?: string) => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">{t("admin.signIn.domains")}</h4>
      <p className="text-xs text-slate-500">{t("admin.signIn.domainsHint")}</p>
      <ul className="space-y-3 text-sm">
        {c.domains.map((d) => (
          <li key={d.domain} className="space-y-1" data-testid="sso-domain">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{d.domain}</span>
              <Badge tone={d.verifiedAt ? "green" : "amber"}>
                {d.verifiedAt ? t("admin.signIn.proven") : t("admin.signIn.notProven")}
              </Badge>
              <span className="ml-auto flex gap-2">
                {!d.verifiedAt && (
                  <Button
                    className="px-2 py-1"
                    onClick={() =>
                      void apply(
                        () => api.sso.verifyDomain(token, c.id, d.domain),
                        t("admin.signIn.domainProven", { domain: d.domain }),
                      )
                    }
                  >
                    {t("admin.signIn.check")}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  className="px-2 py-1"
                  onClick={async () =>
                    (await askConfirm(t("admin.signIn.removeDomainConfirm", { domain: d.domain }))) &&
                    void apply(() => api.sso.removeDomain(token, c.id, d.domain))
                  }
                >
                  {t("admin.signIn.remove")}
                </Button>
              </span>
            </div>
            {!d.verifiedAt && (
              <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[8rem_1fr]">
                <dt className="text-slate-500">{t("admin.signIn.recordName")}</dt>
                <dd className="min-w-0">
                  <CopyValue value={d.record.name} />
                </dd>
                <dt className="text-slate-500">{t("admin.signIn.recordValue")}</dt>
                <dd className="min-w-0">
                  <CopyValue value={d.record.value} />
                </dd>
              </dl>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={onAdd} className="flex gap-2">
        <Input
          required
          value={domain}
          onChange={(e) => onDomain(e.target.value)}
          placeholder="example.com"
          aria-label={t("admin.signIn.addDomain")}
        />
        <Button type="submit" variant="ghost">
          {t("admin.signIn.addDomain")}
        </Button>
      </form>
    </div>
  );
}
