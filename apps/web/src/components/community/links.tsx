"use client";

/** The community from a class and from a Creative Space. */
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { CommunityArea, CommunityBoard } from "@academy/contracts";
import { useEffect, useState } from "react";
import { CommunityAreaPanel } from "./board";
import { useRun } from "./common";

export function ClassCommunityLink({ token, classId, name }: { token: string; classId: string; name: string }) {
  const { t } = useI18n();
  const { run, busy, error } = useRun();
  const [board, setBoard] = useState<CommunityBoard | null>(null);
  useEffect(() => {
    void api.community.board(token).then(setBoard, () => {});
  }, [token]);
  const area = board?.areas.find((a) => a.classId === classId);
  const canMake = board?.manage.classes.some((c) => c.id === classId);
  if (!area && !canMake) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {area ? (
        <a className="text-sm font-medium text-brand-600" href={`/community#area=${area.id}`}>
          {t("community.classDiscussion")}
          {area.unread ? ` · ${area.unread}` : ""} →
        </a>
      ) : (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api.community.createArea(token, { kind: "class", classId, title: name });
              setBoard(await api.community.board(token));
            })
          }
        >
          {t("community.classArea", { name })}
        </Button>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** A Creative Space class room's own area (made on first use by a member of the room). */
export function CreativeCommunity({ token, spaceId }: { token: string; spaceId: string }) {
  const { t } = useI18n();
  const { run, error } = useRun();
  const [area, setArea] = useState<CommunityArea | null>(null);
  useEffect(() => {
    void run(async () => setArea((await api.community.creative(token, spaceId)).area));
  }, [token, spaceId, run]);
  return (
    <section className="space-y-3" aria-label={t("community.creativeTitle")}>
      <p className="text-sm text-slate-500">{t("community.creativeHint")}</p>
      <ErrorText error={error} />
      {area ? <CommunityAreaPanel token={token} area={area} /> : !error && <p>{t("common.loading")}</p>}
    </section>
  );
}
