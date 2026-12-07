"use client";
// Knowledge connectors: creating them, their token once, and each one's card with its settings and status.
import { FormDialog } from "@/components/form-dialog";
import { useState, type FormEvent } from "react";
import {
  localText,
  type ConnectorCatalogEntry,
  type ConnectorManifest,
  type KnowledgeConnectorView,
} from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { API_URL } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ManifestForm, envName } from "./manifest-form";
import { askConfirm } from "@/components/dialogs";
import { CopyLine } from "@/components/steps";
import { MoreHelp } from "@/components/more-help";
import { ConnectorGuide } from "./connector-guide";
import { connectorHeader } from "./connector-header";

/** Only what the form changed is sent; empty secrets keep theirs. */
const changed = (values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));

/** The token, shown once, with how to start the connector where the sources are. */
function TokenPanel({
  token,
  manifest,
  image,
  onDone,
}: {
  token: string;
  manifest: ConnectorManifest | null;
  image: string | null;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const locals = manifest?.settings.filter((f) => f.scope === "local") ?? [];
  const env = [`PORTAL_URL=${API_URL}`, `CONNECTOR_TOKEN=${token}`, ...locals.map((f) => `${envName(f.key)}=…`)];
  const docker = `docker run -d --restart unless-stopped ${env.map((e) => `-e ${e}`).join(" ")} ${image ?? "<image>"}`;
  return (
    <div
      className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm dark:border-amber-900 dark:bg-amber-950/40"
      data-testid="knowledge-token"
    >
      <p className="font-semibold">{t("knowledge.connectors.tokenTitle")}</p>
      <p>{t("knowledge.connectors.tokenOnce")}</p>
      <div className="flex gap-2">
        <Input
          readOnly
          value={token}
          className="flex-1 font-mono text-xs"
          onFocus={(e) => e.target.select()}
          aria-label={t("knowledge.connectors.tokenTitle")}
        />
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(token).then(() => setCopied(true));
          }}
        >
          {copied ? t("knowledge.connectors.copied") : t("knowledge.connectors.copy")}
        </Button>
      </div>
      <p className="font-medium">{t("knowledge.connectors.runDocker")}</p>
      <CopyLine value={docker} />
      <p>{t("knowledge.connectors.runNode", { env: env.map((e) => e.split("=")[0]).join(", ") })}</p>
      <MoreHelp to="knowledge-connectors/run-a-connector-at-your-organisation" />
      <Button type="button" onClick={onDone}>
        {t("knowledge.connectors.tokenDone")}
      </Button>
    </div>
  );
}

function AddConnector({
  token,
  catalog,
  hosting,
  onCreated,
  onCancel,
}: {
  token: string;
  catalog: ConnectorCatalogEntry[];
  hosting: boolean;
  onCreated: (c: KnowledgeConnectorView, connectorToken: string, entry: ConnectorCatalogEntry | null) => void;
  onCancel: () => void;
}) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [type, setType] = useState(catalog[0]?.manifest.id ?? "other");
  const [otherType, setOtherType] = useState("");
  const entry = catalog.find((e) => e.manifest.id === type) ?? null;
  const [mode, setMode] = useState<"customer" | "hosted">("customer");
  const [name, setName] = useState("");
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canHost = Boolean(entry?.hostable && hosting);
  const effectiveMode = canHost ? mode : "customer";

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const kind = entry ? entry.manifest.id : otherType.trim();
      const result = await api.knowledge.createConnector(token, {
        name: name.trim() || (entry ? localText(entry.manifest.name, locale) : kind),
        mode: effectiveMode,
        type: kind,
        // At the organisation, local settings stay there (typed before switching the mode, they are dropped).
        settings: changed(
          effectiveMode === "customer" && entry
            ? Object.fromEntries(
                Object.entries(values).filter(
                  ([k]) => entry.manifest.settings.find((f) => f.key === k)?.scope !== "local",
                ),
              )
            : values,
        ),
      });
      onCreated(result.connector, result.token, entry);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4" data-testid="knowledge-add-connector">
      <h3 className="font-semibold">{t("knowledge.connectors.add")}</h3>
      <form onSubmit={create} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {t("knowledge.connectors.kind")}
          </legend>
          {catalog.map((c) => (
            <label key={c.manifest.id} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="kind"
                className="mt-1"
                checked={type === c.manifest.id}
                onChange={() => (setType(c.manifest.id), setValues({}))}
              />
              <span>
                <span className="font-medium">{localText(c.manifest.name, locale)}</span>
                {c.manifest.description && (
                  <span className="block text-xs text-slate-500">{localText(c.manifest.description, locale)}</span>
                )}
              </span>
            </label>
          ))}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="kind"
              className="mt-1"
              checked={type === "other"}
              onChange={() => (setType("other"), setValues({}))}
            />
            <span>
              <span className="font-medium">{t("knowledge.connectors.other")}</span>
              <span className="block text-xs text-slate-500">{t("knowledge.connectors.otherHint")}</span>
            </span>
          </label>
          {type === "other" && (
            <Field label={t("knowledge.connectors.otherType")}>
              <Input
                required
                pattern="[a-z0-9][a-z0-9.\-]{2,63}"
                placeholder="acme.wiki"
                value={otherType}
                onChange={(e) => setOtherType(e.target.value)}
              />
            </Field>
          )}
          <ConnectorGuide type={type} />
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {t("knowledge.connectors.mode")}
          </legend>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="mode"
              className="mt-1"
              checked={effectiveMode === "customer"}
              onChange={() => setMode("customer")}
            />
            <span>
              <span className="font-medium">{t("knowledge.connectors.modeCustomer")}</span>
              <span className="block text-xs text-slate-500">{t("knowledge.connectors.modeCustomerHint")}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="mode"
              className="mt-1"
              disabled={!canHost}
              checked={effectiveMode === "hosted"}
              onChange={() => setMode("hosted")}
            />
            <span>
              <span className="font-medium">{t("knowledge.connectors.modeHosted")}</span>
              <span className="block text-xs text-slate-500">
                {canHost ? t("knowledge.connectors.modeHostedHint") : t("knowledge.connectors.hostedUnavailable")}
              </span>
            </span>
          </label>
        </fieldset>
        <Field label={t("knowledge.connectors.name")}>
          <Input
            maxLength={120}
            placeholder={entry ? localText(entry.manifest.name, locale) : ""}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {entry && (
          <ManifestForm fields={entry.manifest.settings} values={values} onChange={setValues} mode={effectiveMode} />
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || (type === "other" && !otherType.trim())}>
            {busy ? t("knowledge.common.saving") : t("knowledge.connectors.create")}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("knowledge.common.cancel")}
          </Button>
        </div>
        <ErrorText error={error} />
      </form>
    </Card>
  );
}

function ConnectorCard({
  token,
  connector,
  image,
  onChange,
  onRemoved,
}: {
  token: string;
  connector: KnowledgeConnectorView;
  image: string | null;
  onChange: (c: KnowledgeConnectorView) => void;
  onRemoved: () => void;
}) {
  const { t, locale, dateTime } = useI18n();
  const errorText = useErrorText();
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [newToken, setNewToken] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const m = connector.manifest;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3" data-testid={`knowledge-connector-${connector.id}`}>
      {connectorHeader(t, locale, connector)}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>
          {connector.lastSeenAt
            ? t("knowledge.connectors.lastSeen", { time: dateTime(connector.lastSeenAt) })
            : t("knowledge.connectors.neverSeen")}
        </span>
        {connector.version && <span>{t("knowledge.connectors.version", { version: connector.version })}</span>}
        {connector.hostname && <span>{t("knowledge.connectors.host", { host: connector.hostname })}</span>}
        <span>{t("knowledge.connectors.sources", { count: connector.sources })}</span>
        <span className="font-mono">{connector.tokenPrefix}…</span>
      </div>
      {connector.missing.length > 0 && m && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {t("knowledge.connectors.missingList", {
            fields: connector.missing
              .map((k) => localText(m.settings.find((f) => f.key === k)?.label ?? { en: k }, locale))
              .join(", "),
          })}
        </p>
      )}
      {newToken && <TokenPanel token={newToken} manifest={m} image={image} onDone={() => setNewToken(null)} />}
      {editing && m && (
        <FormDialog open onClose={() => setEditing(false)} size="lg" title={connector.name}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { connector: saved } = await api.knowledge.updateConnector(token, connector.id, {
                  settings: changed(values),
                });
                onChange(saved);
                setValues({});
                setEditing(false);
                setNotice(t("knowledge.connectors.saved"));
              });
            }}
          >
            <ManifestForm
              fields={m.settings}
              values={{ ...connector.settings, ...values }}
              onChange={setValues}
              mode={connector.mode}
              secretsSet={connector.secretsSet}
              localStatus={connector.localStatus}
            />
            <ConnectorGuide type={connector.type} />
            <div className="flex gap-3">
              <Button type="submit" disabled={busy}>
                {t("knowledge.common.save")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {t("knowledge.common.cancel")}
              </Button>
            </div>
          </form>
        </FormDialog>
      )}
      <div className="flex flex-wrap gap-2">
        {m && !editing && (
          <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
            {t("knowledge.connectors.settings")}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={busy || connector.revoked}
          onClick={() =>
            void run(async () => {
              const r = await api.knowledge.testConnector(token, connector.id, changed(values));
              setNotice(t("knowledge.connectors.testOk", { account: r.account ?? connector.name }));
            })
          }
        >
          {busy ? t("knowledge.connectors.testing") : t("knowledge.connectors.test")}
        </Button>
        {connector.mode === "customer" && (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (!(await askConfirm(t("knowledge.connectors.renewConfirm")))) return;
              void run(async () => {
                const r = await api.knowledge.renewToken(token, connector.id);
                onChange(r.connector);
                setNewToken(r.token);
              });
            }}
          >
            {t("knowledge.connectors.renew")}
          </Button>
        )}
        {!connector.revoked && (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (!(await askConfirm(t("knowledge.connectors.revokeConfirm")))) return;
              void run(async () => onChange((await api.knowledge.revokeConnector(token, connector.id)).connector));
            }}
          >
            {t("knowledge.connectors.revoke")}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (!(await askConfirm(t("knowledge.connectors.removeConfirm", { name: connector.name })))) return;
            void run(async () => {
              await api.knowledge.deleteConnector(token, connector.id);
              onRemoved();
            });
          }}
        >
          {t("knowledge.common.delete")}
        </Button>
      </div>
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

export function ConnectorsPanel({
  token,
  catalog,
  hosting,
  connectors,
  onChange,
}: {
  token: string;
  catalog: ConnectorCatalogEntry[];
  hosting: boolean;
  connectors: KnowledgeConnectorView[];
  onChange: (connectors: KnowledgeConnectorView[]) => void;
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<{
    token: string;
    manifest: ConnectorManifest | null;
    image: string | null;
  } | null>(null);
  const imageOf = (type: string) => catalog.find((e) => e.manifest.id === type)?.image ?? null;

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-slate-500">{t("knowledge.connectors.intro")}</p>
      {created && (
        <TokenPanel
          token={created.token}
          manifest={created.manifest}
          image={created.image}
          onDone={() => setCreated(null)}
        />
      )}
      <Button type="button" onClick={() => setAdding(true)}>
        {t("knowledge.connectors.add")}
      </Button>
      {/* Adding a connector happens in a window. */}
      <FormDialog open={adding} onClose={() => setAdding(false)} size="xl" title={t("knowledge.connectors.add")}>
        <AddConnector
          token={token}
          catalog={catalog}
          hosting={hosting}
          onCancel={() => setAdding(false)}
          onCreated={(c, connectorToken, entry) => {
            onChange([...connectors, c]);
            setAdding(false);
            if (c.mode === "customer")
              setCreated({ token: connectorToken, manifest: entry?.manifest ?? null, image: entry?.image ?? null });
          }}
        />
      </FormDialog>
      {connectors.length === 0 && !adding && (
        <p className="text-sm text-slate-500">{t("knowledge.connectors.empty")}</p>
      )}
      {connectors.map((c) => (
        <ConnectorCard
          key={c.id}
          token={token}
          connector={c}
          image={imageOf(c.type)}
          onChange={(next) => onChange(connectors.map((x) => (x.id === next.id ? next : x)))}
          onRemoved={() => onChange(connectors.filter((x) => x.id !== c.id))}
        />
      ))}
    </div>
  );
}
