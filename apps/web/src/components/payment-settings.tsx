"use client";
/** Admin → Sales → Payments: the organisation's own Stripe account, the payment route and its status (ADR 0200). */
import { useCallback, useEffect, useState } from "react";
import type { OwnProvider, PaymentRoute, PaymentSettingsView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Fact, Facts } from "@/components/kit-views";
import { StripeKeysDialog } from "@/components/payments/stripe-keys-dialog";

/** A value to copy, e.g. a webhook address. */
export function Copyable({ value, label }: { value: string; label: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-start gap-2">
      <code
        aria-label={label}
        className="min-w-0 flex-1 break-all rounded-lg bg-slate-100 px-3 py-2 text-xs dark:bg-slate-800"
      >
        {value}
      </code>
      <Button
        type="button"
        variant="secondary"
        onClick={() =>
          navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
        }
      >
        {copied ? t("account.tokens.copied") : t("account.tokens.copy")}
      </Button>
    </div>
  );
}

/** The saved VAT and invoice options of the own Stripe account; “Change keys and tax settings” edits them. */
function OwnOptions({ settings }: { settings: PaymentSettingsView }) {
  const { t } = useI18n();
  const yesNo = (on: boolean) => t(on ? "common.yes" : "common.no");
  return (
    <Facts>
      <Fact label={t("admin.payments.smallBusiness")}>{yesNo(settings.smallBusiness)}</Fact>
      {settings.smallBusiness && <Fact label={t("admin.payments.vatNote")}>{settings.vatNote || "–"}</Fact>}
      <Fact label={t("admin.payments.automaticTax")}>{yesNo(settings.automaticTax && !settings.smallBusiness)}</Fact>
      <Fact label={t("admin.payments.invoiceNote")}>{settings.invoiceNote || "–"}</Fact>
    </Facts>
  );
}

/**
 * The payment status line: the own Stripe account (name, live or test, key, when saved), sales through the
 * marketplace, or what is missing.
 */
function statusElement(
  t: ReturnType<typeof useI18n>["t"],
  settings: PaymentSettingsView,
  dateTime: ReturnType<typeof useI18n>["dateTime"],
) {
  const { current } = settings.route;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="payment-status">
      {settings.source === "organisation" && settings.account ? (
        <>
          <span className="font-medium">
            {settings.account.name
              ? t("admin.payments.statusOwn", { account: settings.account.name })
              : t("admin.payments.statusOwnUnnamed")}
          </span>
          <Badge tone={settings.account.livemode ? "green" : "amber"}>
            {settings.account.livemode ? t("admin.payments.live") : t("admin.payments.test")}
          </Badge>
          <span className="text-xs text-slate-500">
            {t("admin.payments.keyHint", { hint: settings.account.keyHint })} · {dateTime(settings.account.updatedAt)}
          </span>
        </>
      ) : (
        <span
          className={
            settings.source === "marketplace"
              ? "text-slate-600 dark:text-slate-300"
              : "font-medium text-amber-700 dark:text-amber-300"
          }
        >
          {settings.source === "marketplace"
            ? t("admin.payments.statusMarketplace")
            : current === "marketplace"
              ? t("admin.payments.statusMarketplaceNotReady")
              : current === null
                ? t("admin.payments.statusNoWay")
                : t("admin.payments.statusNone")}
        </span>
      )}
    </div>
  );
}

/** Admin → Sales: connect the organisation's own Stripe account, or sell through the platform's marketplace where it allows that (ADR 0200). */
export function PaymentSettings({ token, onChange }: { token: string; onChange?: () => void }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [settings, setSettings] = useState<PaymentSettingsView | null>(null);
  const [keys, setKeys] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.paymentSettings(token).then(setSettings, (e) => setError(errorText(e)));
  }, [token, errorText]);
  useEffect(load, [load]);

  if (!settings) return null;
  // A connected account of its own, whether it sells with it now or not.
  const own = !!settings.account;
  const { allowed, current } = settings.route;

  async function choose(route: PaymentRoute) {
    setError(null);
    setNotice(null);
    try {
      await api.savePaymentRoute(token, route);
      setNotice(t("admin.payments.routeSaved"));
      load();
      onChange?.();
    } catch (err) {
      setError(errorText(err));
    }
  }
  /** The provider on its own account (ADR 0259), where it can choose between several. */
  async function chooseProvider(provider: OwnProvider) {
    setError(null);
    setNotice(null);
    try {
      await api.saveOwnProvider(token, provider);
      setNotice(t("ownProviders.saved"));
      load();
      onChange?.();
    } catch (err) {
      setError(errorText(err));
    }
  }
  const saved = (done: string) => {
    setError(null);
    setNotice(done);
    load();
    onChange?.();
  };

  async function disconnect() {
    if (!(await askConfirm(t("admin.payments.disconnectConfirm")))) return;
    setError(null);
    try {
      await api.disconnectPayments(token);
      setNotice(t("admin.payments.disconnected"));
      load();
      onChange?.();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Card className="space-y-5">
      <div>
        <h2 className="font-semibold">{t("admin.payments.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.payments.intro")}</p>
      </div>

      {allowed.own && allowed.marketplace && (
        <fieldset className="space-y-2 text-sm" data-testid="payment-route">
          <legend className="mb-1 font-medium">{t("admin.payments.routeTitle")}</legend>
          {(["own", "marketplace"] as const).map((r) => (
            <label key={r} className="flex items-start gap-2">
              <input
                type="radio"
                name="payment-route"
                className="mt-1"
                checked={current === r}
                onChange={() => void choose(r)}
              />
              <span>
                {t(`admin.payments.route.${r}`)}
                <span className="block text-xs text-slate-500">{t(`admin.payments.routeHint.${r}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {current === "own" && settings.ownProvider.choices.some((p) => p !== settings.ownProvider.current) && (
        <Field label={t("ownProviders.title")} hint={t("ownProviders.hint")}>
          <Select
            value={
              settings.ownProvider.choices.includes(settings.ownProvider.current) ? settings.ownProvider.current : ""
            }
            onChange={(e) => e.target.value && void chooseProvider(e.target.value as OwnProvider)}
            data-testid="own-provider"
          >
            {/* The one it sells with isn't ready any more (e.g. Stripe not connected): it chooses one that is. */}
            {!settings.ownProvider.choices.includes(settings.ownProvider.current) && (
              <option value="">{t("ownProviders.choose")}</option>
            )}
            {settings.ownProvider.choices.map((p) => (
              <option key={p} value={p}>
                {t(`ownProviders.providers.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {statusElement(t, settings, dateTime)}

      {!allowed.own && (
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          <p>{t("admin.payments.ownNotAllowed")}</p>
          {own && (
            <Button type="button" variant="ghost" onClick={disconnect}>
              {t("admin.payments.disconnect")}
            </Button>
          )}
          {notice && (
            <p className="text-sm text-green-700 dark:text-green-400" role="status">
              {notice}
            </p>
          )}
          <ErrorText error={error} />
        </div>
      )}

      {allowed.own && (
        <div className="space-y-3">
          {own && <OwnOptions settings={settings} />}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => setKeys(true)} data-testid="payment-keys-open">
              {own ? t("admin.payments.change") : t("admin.payments.connect")}
            </Button>
            {own && (
              <Button type="button" variant="ghost" onClick={disconnect}>
                {t("admin.payments.disconnect")}
              </Button>
            )}
          </div>
          {notice && (
            <p className="text-sm text-green-700 dark:text-green-400" role="status">
              {notice}
            </p>
          )}
          <ErrorText error={error} />
          {keys && (
            <StripeKeysDialog open token={token} settings={settings} onClose={() => setKeys(false)} onSaved={saved} />
          )}
        </div>
      )}
    </Card>
  );
}
