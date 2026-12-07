// A knowledge connector's card header: its name, kind and mode, and whether it is online, revoked or missing settings.
import { localText, type KnowledgeConnectorView } from "@academy/contracts";
import { Badge } from "@/components/ui";
import type { useI18n } from "@/lib/i18n";

/** The card's header: name, kind (from its manifest) and mode, and its status badges. */
export function connectorHeader(t: ReturnType<typeof useI18n>["t"], locale: string, connector: KnowledgeConnectorView) {
  const m = connector.manifest;
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="font-semibold">{connector.name}</h3>
        <p className="text-xs text-slate-500">
          {m ? localText(m.name, locale) : connector.type} ·{" "}
          {connector.mode === "hosted" ? t("knowledge.connectors.modeHosted") : t("knowledge.connectors.modeCustomer")}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {connector.revoked ? (
          <Badge tone="amber">{t("knowledge.connectors.revoked")}</Badge>
        ) : (
          <Badge tone={connector.online ? "green" : "slate"}>
            {connector.online ? t("knowledge.connectors.online") : t("knowledge.connectors.offline")}
          </Badge>
        )}
        {connector.missing.length > 0 && (
          <Badge tone="amber">{t("knowledge.connectors.missing", { count: connector.missing.length })}</Badge>
        )}
      </div>
    </div>
  );
}
