"use client";

/** Advanced: encryption keys. */
import { DestroyKeys } from "@/components/security/destroy-keys";
import { OwnKeyService } from "@/components/security/own-key-service";
import { Badge, Button, Card } from "@/components/ui";
import { api, type TenantKey } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { PanelHeader, useFeedback } from "./common";

// ── Advanced: encryption keys ─────────────────────────────────────────────

export function KeysPanel({ token, owner }: { token: string; owner: boolean }) {
  const { t, dateTime } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [keys, setKeys] = useState<TenantKey[] | null>(null);
  const load = useCallback(() => {
    void quiet(async () => setKeys((await api.keys(token)).keys));
  }, [token, quiet]);
  useEffect(load, [load]);
  const act = (fn: () => Promise<string>) =>
    run(async () => {
      try {
        return await fn();
      } finally {
        load();
      }
    });
  const host = (url: string | null) => {
    try {
      return url ? new URL(url).host : "";
    } catch {
      return url ?? "";
    }
  };

  return (
    <Card className="space-y-4">
      <PanelHeader title={t("admin.advanced.keys.title")} subtitle={t("admin.advanced.keys.subtitle")} />
      {view}
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800" data-testid="key-list">
        {keys?.length === 0 && <li className="py-2 text-slate-500">{t("admin.advanced.keys.empty")}</li>}
        {keys?.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="font-medium">{t("admin.advanced.keys.version", { version: k.version })}</span>
            <Badge tone={k.status === "active" ? "green" : k.status === "destroyed" ? "amber" : "slate"}>
              {t(`admin.advanced.keys.states.${k.status}`)}
            </Badge>
            <span>
              {k.provider === "external"
                ? t("admin.advanced.keys.ownKey", { host: host(k.externalUrl) })
                : t("admin.advanced.keys.platformKey")}
            </span>
            <span className="ml-auto text-xs text-slate-500">{dateTime(k.createdAt)}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() =>
            act(async () =>
              t("admin.advanced.keys.rotated", {
                version: (await api.rotateKey(token)).key.version,
              }),
            )
          }
        >
          {t("admin.advanced.keys.rotate")}
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            act(async () => {
              const { rewritten } = await api.reencrypt(token);
              return t("admin.advanced.keys.reencrypted", {
                count: Object.values(rewritten).reduce((a, b) => a + b, 0),
              });
            })
          }
        >
          {t("admin.advanced.keys.reencrypt")}
        </Button>
        {owner && <OwnKeyService token={token} onSaved={(msg) => act(async () => msg)} />}
      </div>
      {owner && <DestroyKeys token={token} act={act} />}
    </Card>
  );
}
