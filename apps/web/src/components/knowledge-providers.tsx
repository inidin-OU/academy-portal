"use client";

// Knowledge providers by API: the list, the form that adds or changes one, and its test.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { KnowledgeProviderView, SaveKnowledgeProviderRequest } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { ProviderTest } from "@/components/knowledge/provider-test";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Knowledge providers by API (ADR 0232): sources the platform or an organisation buys or subscribes
 * to, asked through their own interface. The key is sealed and never shown again; the contract's
 * rights and duties go with every result into the source register. Content is read for the work at
 * hand and never kept.
 */

const euro = (n: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(n);
const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
const params = (text: string) =>
  Object.fromEntries(
    lines(text)
      .map((l) => l.split("=").map((x) => x.trim()))
      .filter((p) => p.length === 2 && p[0])
      .map((p) => [p[0]!, p[1]!]),
  );

type Draft = {
  name: string;
  protocol: "rest" | "mcp";
  endpoint: string;
  authHeader: string;
  secret: string;
  removeSecret: boolean;
  method: "GET" | "POST";
  queryParam: string;
  params: string;
  searchTool: string;
  queryArg: string;
  fetchTool: string;
  urlArg: string;
  resultsPath: string;
  titlePath: string;
  urlPath: string;
  textPath: string;
  rights: string;
  duties: string;
  cautions: string;
  termsUrl: string;
  contract: string;
  trust: "official" | "expert" | "general" | "low";
  languages: string;
  enabled: boolean;
  costPerCall: string;
  monthlyEur: string;
};

/** Name, protocol, address and key of the draft (the key itself is never shown again). */
const connectionDraft = (p: KnowledgeProviderView | null) => ({
  name: p?.name ?? "",
  protocol: p?.protocol ?? "rest",
  endpoint: p?.endpoint ?? "https://",
  authHeader: p?.authHeader ?? "Authorization",
  secret: "",
  removeSecret: false,
});

/** How a REST provider is asked: method, query parameter and fixed parameters (one `key=value` a line). */
const restDraft = (rest: KnowledgeProviderView["rest"] | undefined) => ({
  method: rest?.method ?? ("GET" as const),
  queryParam: rest?.queryParam ?? "q",
  params: Object.entries(rest?.params ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join("\n"),
});

/** Which tools of an MCP provider search and fetch, and their arguments. */
const mcpDraft = (mcp: KnowledgeProviderView["mcp"] | undefined) => ({
  searchTool: mcp?.searchTool ?? "",
  queryArg: mcp?.queryArg ?? "query",
  fetchTool: mcp?.fetchTool ?? "",
  urlArg: mcp?.urlArg ?? "url",
});

/** Where results, titles, links and texts stand in the provider's answer. */
const mappingDraft = (
  map: { resultsPath?: string; titlePath?: string; urlPath?: string; textPath?: string } | null,
) => ({
  resultsPath: map?.resultsPath ?? "",
  titlePath: map?.titlePath ?? "title",
  urlPath: map?.urlPath ?? "url",
  textPath: map?.textPath ?? "text",
});

/** The contract's rights, duties, cautions and where its terms stand. */
const termsDraft = (p: KnowledgeProviderView | null) => ({
  rights: p?.rights ?? "",
  duties: (p?.duties ?? []).join("\n"),
  cautions: p?.cautions ?? "",
  termsUrl: p?.termsUrl ?? "",
  contract: p?.contract ?? "",
});

/** How far its results are trusted, their languages, whether it is on, and what it costs. */
const settingsDraft = (p: KnowledgeProviderView | null) => ({
  trust: (p?.trust as Draft["trust"]) ?? "expert",
  languages: (p?.languages ?? []).join(", "),
  enabled: p?.enabled ?? false,
  costPerCall: String(p?.costPerCall ?? 0),
  monthlyEur: p?.monthlyEur == null ? "" : String(p.monthlyEur),
});

/** A form draft of a provider (`p`), or of a new one with the usual defaults. */
function draftOf(p: KnowledgeProviderView | null): Draft {
  return {
    ...connectionDraft(p),
    ...restDraft(p?.rest),
    ...mcpDraft(p?.mcp),
    ...mappingDraft(p?.rest ?? p?.mcp ?? null),
    ...termsDraft(p),
    ...settingsDraft(p),
  };
}

function bodyOf(d: Draft): SaveKnowledgeProviderRequest {
  const map = {
    resultsPath: d.resultsPath.trim(),
    titlePath: d.titlePath.trim(),
    urlPath: d.urlPath.trim(),
    textPath: d.textPath.trim(),
  };
  return {
    name: d.name.trim(),
    protocol: d.protocol,
    endpoint: d.endpoint.trim(),
    authHeader: d.authHeader.trim() || null,
    ...(d.removeSecret ? { secret: null } : d.secret ? { secret: d.secret } : {}),
    ...(d.protocol === "rest"
      ? { rest: { ...map, method: d.method, queryParam: d.queryParam.trim(), params: params(d.params) } }
      : {
          mcp: {
            ...map,
            searchTool: d.searchTool.trim(),
            queryArg: d.queryArg.trim(),
            urlArg: d.urlArg.trim(),
            ...(d.fetchTool.trim() ? { fetchTool: d.fetchTool.trim() } : {}),
          },
        }),
    rights: d.rights.trim(),
    duties: lines(d.duties),
    cautions: d.cautions.trim() || null,
    termsUrl: d.termsUrl.trim() || null,
    contract: d.contract.trim() || null,
    trust: d.trust,
    languages: d.languages
      .split(",")
      .map((l) => l.trim().toLowerCase())
      .filter((l) => /^[a-z]{2}$/.test(l)),
    enabled: d.enabled,
    costPerCall: Number(d.costPerCall) || 0,
    monthlyEur: d.monthlyEur.trim() ? Number(d.monthlyEur) : null,
  };
}

function ProviderForm({
  token,
  base,
  provider,
  canWrite,
  onDone,
  onDirty,
}: {
  token: string;
  base: string;
  provider: KnowledgeProviderView | null;
  canWrite: boolean;
  onDone: () => void;
  /** Whether something was typed and not saved yet (the window asks before closing then). */
  onDirty?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [d, setD] = useState<Draft>(() => draftOf(provider));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(provider));
  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);

  async function run(f: () => Promise<unknown>, done = true) {
    setBusy(true);
    setError(null);
    try {
      await f();
      if (done) onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() =>
      provider
        ? api.knowledgeProviders.update(token, base, provider.id, bodyOf(d))
        : api.knowledgeProviders.create(token, base, bodyOf(d)),
    );
  };

  const text = (k: keyof Draft, label: string, extra: { hint?: string; type?: string; placeholder?: string } = {}) => (
    <Field label={label} hint={extra.hint}>
      <Input
        type={extra.type ?? "text"}
        value={d[k] as string}
        onChange={(e) => set(k, e.target.value as never)}
        placeholder={extra.placeholder}
        disabled={!canWrite}
      />
    </Field>
  );

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="knowledge-provider-form">
      <div className="grid gap-3 sm:grid-cols-2">
        {text("name", t("providers.name"))}
        <Field label={t("providers.protocol")}>
          <Select
            value={d.protocol}
            onChange={(e) => set("protocol", e.target.value as Draft["protocol"])}
            disabled={!canWrite}
          >
            <option value="rest">{t("providers.rest")}</option>
            <option value="mcp">{t("providers.mcp")}</option>
          </Select>
        </Field>
        {text("endpoint", t("providers.endpoint"), { type: "url", hint: t("providers.endpointHint") })}
        {text("authHeader", t("providers.authHeader"), { hint: t("providers.authHeaderHint") })}
        <Field
          label={t("providers.secret")}
          hint={provider?.hasSecret ? t("providers.secretKept") : t("providers.secretHint")}
        >
          <Input
            type="password"
            autoComplete="new-password"
            value={d.secret}
            onChange={(e) => set("secret", e.target.value)}
            disabled={!canWrite || d.removeSecret}
          />
        </Field>
        {provider?.hasSecret && (
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input
              type="checkbox"
              checked={d.removeSecret}
              onChange={(e) => set("removeSecret", e.target.checked)}
              disabled={!canWrite}
            />
            {t("providers.removeSecret")}
          </label>
        )}
      </div>

      <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <legend className="px-1 text-sm font-semibold">{t("providers.search")}</legend>
        {d.protocol === "rest" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("providers.method")}>
              <Select
                value={d.method}
                onChange={(e) => set("method", e.target.value as Draft["method"])}
                disabled={!canWrite}
              >
                {(["GET", "POST"] as const).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            {text("queryParam", t("providers.queryParam"))}
            <Field label={t("providers.params")} hint={t("providers.paramsHint")}>
              <Textarea
                rows={2}
                value={d.params}
                onChange={(e) => set("params", e.target.value)}
                disabled={!canWrite}
              />
            </Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {text("searchTool", t("providers.searchTool"))}
            {text("queryArg", t("providers.queryArg"))}
            {text("fetchTool", t("providers.fetchTool"), { hint: t("providers.fetchToolHint") })}
            {text("urlArg", t("providers.urlArg"))}
          </div>
        )}
        <p className="text-xs text-slate-500">{t("providers.mappingHint")}</p>
        <div className="grid gap-3 sm:grid-cols-4">
          {text("resultsPath", t("providers.resultsPath"), { placeholder: "data.items" })}
          {text("titlePath", t("providers.titlePath"))}
          {text("urlPath", t("providers.urlPath"))}
          {text("textPath", t("providers.textPath"))}
        </div>
      </fieldset>

      <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <legend className="px-1 text-sm font-semibold">{t("providers.contractHeading")}</legend>
        <Field label={t("providers.rights")} hint={t("providers.rightsHint")}>
          <Textarea
            rows={2}
            required
            value={d.rights}
            onChange={(e) => set("rights", e.target.value)}
            disabled={!canWrite}
          />
        </Field>
        <Field label={t("providers.duties")} hint={t("providers.dutiesHint")}>
          <Textarea rows={2} value={d.duties} onChange={(e) => set("duties", e.target.value)} disabled={!canWrite} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          {text("cautions", t("providers.cautions"))}
          {text("termsUrl", t("providers.termsUrl"), { type: "url" })}
        </div>
        <Field label={t("providers.contract")}>
          <Textarea
            rows={2}
            value={d.contract}
            onChange={(e) => set("contract", e.target.value)}
            disabled={!canWrite}
          />
        </Field>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-4">
        <Field label={t("providers.trust")}>
          <Select value={d.trust} onChange={(e) => set("trust", e.target.value as Draft["trust"])} disabled={!canWrite}>
            {(["official", "expert", "general", "low"] as const).map((x) => (
              <option key={x} value={x}>
                {t(`providers.trusts.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        {text("languages", t("providers.languages"), { placeholder: "de, en" })}
        {text("costPerCall", t("providers.costPerCall"), { type: "number" })}
        {text("monthlyEur", t("providers.monthlyEur"), { type: "number", hint: t("providers.monthlyHint") })}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={d.enabled}
          onChange={(e) => set("enabled", e.target.checked)}
          disabled={!canWrite}
        />
        {t("providers.enabled")}
      </label>

      <ErrorText error={error} />
      {canWrite && (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !d.name.trim() || !d.rights.trim()}>
            {t("providers.save")}
          </Button>
          {provider && (
            <Button
              type="button"
              variant="ghost"
              className="text-red-700 dark:text-red-400"
              disabled={busy}
              onClick={async () =>
                (await askConfirm(t("providers.deleteConfirm", { name: provider.name }))) &&
                run(() => api.knowledgeProviders.remove(token, base, provider.id))
              }
            >
              {t("providers.delete")}
            </Button>
          )}
        </div>
      )}

      {provider && canWrite && <ProviderTest token={token} base={base} providerId={provider.id} />}
    </form>
  );
}

/** The organisation's providers (`/v1/admin/knowledge-providers`). */
export function KnowledgeProvidersPanel({ token, base, canWrite }: { token: string; base: string; canWrite: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [providers, setProviders] = useState<KnowledgeProviderView[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.knowledgeProviders.list(token, base).then(
      (r) => (setProviders(r.providers), setError(null)),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated each render.
  }, [token, base, errorText]);
  useEffect(load, [load]);

  const [dirty, setDirty] = useState(false);
  const close = () => {
    setOpen(null);
    setDirty(false);
  };
  const done = () => {
    close();
    load();
  };
  const current = open && open !== "new" ? providers?.find((p) => p.id === open) : undefined;

  return (
    <Card>
      <div className="space-y-4" data-testid="knowledge-providers">
        <div>
          <h2 className="text-base font-semibold">{t("providers.heading")}</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t("providers.introOrganisation")}</p>
        </div>
        <ErrorText error={error} />
        {providers && (
          <SummaryList empty={t("providers.empty")} label={t("providers.heading")}>
            {providers.map((p) => (
              <SummaryRow
                key={p.id}
                title={p.name}
                meta={`${t("providers.month", { calls: p.calls, spent: euro(p.spentEur) })}${p.monthlyEur !== null ? ` / ${euro(p.monthlyEur)}` : ""}`}
                aside={
                  <>
                    <Badge>{p.protocol.toUpperCase()}</Badge>
                    <Badge tone={p.enabled ? "green" : "slate"}>
                      {t(p.enabled ? "providers.on" : "providers.off")}
                    </Badge>
                  </>
                }
                onOpen={() => setOpen(p.id)}
              />
            ))}
          </SummaryList>
        )}
        {canWrite && (
          <Button type="button" variant="secondary" onClick={() => setOpen("new")}>
            {t("providers.add")}
          </Button>
        )}
        {(open === "new" || current) && (
          <FormDialog
            open
            onClose={close}
            size="lg"
            title={current ? current.name : t("providers.add")}
            dirty={dirty}
            testId="knowledge-provider-dialog"
          >
            <ProviderForm
              token={token}
              base={base}
              provider={current ?? null}
              canWrite={canWrite}
              onDone={done}
              onDirty={setDirty}
            />
          </FormDialog>
        )}
      </div>
    </Card>
  );
}
