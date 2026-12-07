"use client";
import { useState } from "react";
import type { KnowledgeProviderTest } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, Field, Input } from "@/components/ui";

/** A test search at a saved knowledge provider: what it finds for a query, nothing kept. */
export function ProviderTest({ token, base, providerId }: { token: string; base: string; providerId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<KnowledgeProviderTest | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setTest((await api.knowledgeProviders.test(token, base, providerId, query.trim())).test);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("providers.testQuery")}>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>
        <Button type="button" variant="secondary" disabled={busy || query.trim().length < 2} onClick={() => void run()}>
          {t("providers.test")}
        </Button>
      </div>
      <ErrorText error={error} />
      {test && (
        <div className="text-sm" data-testid="knowledge-provider-test">
          {!test.ok ? (
            <p className="text-red-700 dark:text-red-400">{test.error}</p>
          ) : test.hits.length ? (
            <ul className="space-y-1">
              {test.hits.map((h) => (
                <li key={h.url} className="min-w-0">
                  <span className="font-medium">{h.title || h.url}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {h.url} · {t("providers.chars", { count: h.chars })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-amber-700 dark:text-amber-400">{t("providers.noHits")}</p>
          )}
        </div>
      )}
    </div>
  );
}
