"use client";

/**
 * Uploaded files in the organisation's knowledge (ADR 0400): upload areas (administrators), the
 * upload of files or a folder with the rights question, the queue, the uploads and their state, and
 * the administrators' decisions on trainers' uploads. The parts are in ./uploads/; this file puts
 * them together as tabs.
 */

import { useEffect, useState } from "react";
import type { KnowledgeUploadAreaView } from "@academy/contracts";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { HeldUploadsPanel } from "./held-uploads";
import { PillTabs, useSubTab, useTab } from "@/components/tabs";
import { UploadAreasPanel } from "./uploads/areas";
import { UploadsList } from "./uploads/list";
import { UploadPanel } from "./uploads/panel";

export { UploadAreasPanel } from "./uploads/areas";
export { UploadsList } from "./uploads/list";
export { UploadPanel } from "./uploads/panel";
export type { Queued } from "./uploads/panel";

type UploadPart = "upload" | "list" | "held" | "areas";

/**
 * Everything about uploads, one part at a time (no waterfall pages): upload, the
 * uploads, and for administrators the uploads waiting for a decision and the upload areas. All parts
 * stay mounted, so a running upload queue goes on while another part is looked at. On its own page
 * the part is the address's tab (`#held`); inside Admin → Knowledge a tab of its tab (`#uploads/held`).
 */
export function UploadsTab({ token, admin, page = false }: { token: string; admin: boolean; page?: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [areas, setAreas] = useState<KnowledgeUploadAreaView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [held, setHeld] = useState<number | undefined>(undefined);
  const parts: UploadPart[] = admin ? ["upload", "list", "held", "areas"] : ["upload", "list"];
  const asPage = useTab(parts);
  const asSub = useSubTab(parts);
  const [part, setPart] = page ? asPage : asSub;
  useEffect(() => {
    api.knowledge.uploadAreas(token).then(
      (r) => setAreas(r.areas),
      (err) => setError(errorText(err)),
    );
    // errorText is recreated each render.
  }, [token, errorText]);
  if (!areas) return <ErrorText error={error} />;
  const label = (p: UploadPart) =>
    p === "list"
      ? admin
        ? t("knowledge.uploads.all")
        : t("knowledge.uploads.mine")
      : p === "areas"
        ? t("knowledge.uploads.areas.title")
        : t(`knowledge.uploads.parts.${p}`);
  return (
    <div className="space-y-4">
      <PillTabs
        tabs={parts.map((id) => ({
          id,
          label: label(id),
          count: id === "held" ? held : id === "areas" ? areas.length : undefined,
        }))}
        value={part}
        onChange={setPart}
        label={t("knowledge.uploads.title")}
      />
      <div hidden={part !== "upload"}>
        <UploadPanel token={token} areas={areas} admin={admin} onUploaded={() => setRefresh((n) => n + 1)} />
      </div>
      <div hidden={part !== "list"}>
        <UploadsList token={token} admin={admin} refresh={refresh} />
      </div>
      {admin && (
        <div hidden={part !== "held"}>
          <HeldUploadsPanel token={token} onCount={setHeld} onDecided={() => setRefresh((n) => n + 1)} />
        </div>
      )}
      {admin && (
        <div hidden={part !== "areas"}>
          <UploadAreasPanel token={token} areas={areas} onChange={setAreas} />
        </div>
      )}
    </div>
  );
}
