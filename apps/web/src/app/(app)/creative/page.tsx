"use client";
// The creative space's home: the rooms one takes part in, one's canvases, opening a class room and the settings.
import { useCallback, useEffect, useState } from "react";
import type {
  AuthResponse,
  ClassSummary,
  CreativeAccess,
  CreativeCanvasEntry,
  CreativeScope,
  CreativeSpace,
} from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Select } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { useTab } from "@/components/tabs";
import { headerButtons, roomsElement, teachesIn } from "./_home-parts";

const TABS = ["rooms", "canvases"] as const;
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The creative space's home for the signed-in person (nothing while signed out). */
export default function CreativePage() {
  const { session } = useAuth();
  return session ? <CreativeHome key={session.token} session={session} /> : null;
}
function CreativeHome({ session }: { session: AuthResponse }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [scope, setScope] = useState<CreativeScope>(
    session.kind === "account" || !session.user.tenantId ? "platform" : "organisation",
  );
  const [access, setAccess] = useState<CreativeAccess | null>(null);
  const [spaces, setSpaces] = useState<CreativeSpace[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [classes, setClasses] = useState<ClassSummary[]>([]);

  const [archived, setArchived] = useState(false);
  const [canvases, setCanvases] = useState<CreativeCanvasEntry[]>([]);
  const [tab, setTab] = useTab(TABS);
  /** Settings and opening a room are windows (no cards stacked above the rooms). */
  const [dialog, setDialog] = useState<"settings" | "room" | null>(null);
  const client = api.creative(session.token);
  useEffect(() => {
    let live = true;
    setAccess(null);
    setSpaces([]);
    setCanvases([]);
    setError(null);
    void (async () => {
      const a = await api.creative(session.token).access(scope);
      const [rooms, mine] = await Promise.all([
        a.enabled && a.canParticipate ? api.creative(session.token).list(scope) : { spaces: [] },
        a.enabled && a.canParticipate ? api.creative(session.token).myCanvases(scope) : { canvases: [] },
      ]);
      // Classes this trainer may open a room for: those without one yet.
      const taught =
        a.enabled && a.canTeach && scope === "organisation"
          ? (await api.classes(session.token)).classes.filter((c) => !c.creativeSpaceId)
          : [];
      if (live) {
        setAccess(a);
        setSpaces(rooms.spaces);
        setClasses(taught);
        setCanvases(mine.canvases);
      }
    })().catch((e) => {
      if (live) setError(errorText(e));
    });
    return () => {
      live = false;
    };
  }, [scope, session.token, revision, errorText]);
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await action();
        setRevision((n) => n + 1);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  const teaches = teachesIn(access, scope);
  const classRooms = spaces.filter((s) => s.kind === "class" && s.status === "active");
  const shownTab = tab === "canvases" && classRooms.length ? "canvases" : "rooms";
  const listed = spaces.filter((s) => archived || s.status !== "archived");
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("creative.title")}</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-500">{t("creative.subtitle")}</p>
        </div>
        {access && headerButtons(t, { access, teaches, setDialog })}
      </header>
      <ErrorText error={error} />
      {access && access.scopes.length > 1 && (
        <Field label={t("creative.scope")}>
          <Select value={scope} disabled={busy} onChange={(e) => setScope(e.target.value as CreativeScope)}>
            {access.scopes.map((s) => (
              <option key={s} value={s}>
                {t(`creative.scopes.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {!access && !error && <p>{t("common.loading")}</p>}
      {access && (
        <>
          <Badge>{t(`creative.scopes.${scope}`)}</Badge>
          {!access.enabled && (
            <Card>
              <p>{t("creative.disabled")}</p>
            </Card>
          )}
          {access.enabled &&
            access.canParticipate &&
            roomsElement(t, { teaches, listed, classRooms, shownTab, setTab, canvases, archived, setArchived })}
          <FormDialog
            open={dialog === "settings"}
            onClose={() => setDialog(null)}
            size="lg"
            title={t("creative.settings")}
            intro={t("creative.settingsHint")}
            error={dialog === "settings" ? error : null}
          >
            <div className="space-y-4">
              <Button
                disabled={busy}
                variant={access.enabled ? "secondary" : "primary"}
                onClick={() => void run(() => client.settings(scope, !access.enabled))}
              >
                {t(access.enabled ? "creative.disable" : "creative.enable")}
              </Button>
            </div>
          </FormDialog>
          <FormDialog
            open={dialog === "room"}
            onClose={() => setDialog(null)}
            size="lg"
            title={t("creative.openRoom")}
            intro={t("creative.openRoomHint")}
            error={dialog === "room" ? error : null}
          >
            {!classes.length && <p className="text-sm text-slate-500">{t("creative.noClassWithoutRoom")}</p>}
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {classes.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{c.name}</span>{" "}
                    <span className="text-sm text-slate-500">
                      · {t(`creative.classAccess.${c.access}`)} ·{" "}
                      {t("creative.room.members", { n: c.learners + c.teachers })}
                    </span>
                  </span>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const r = await client.openClassRoom(c.id);
                        window.location.assign(`/creative/${r.space.id}`);
                      })
                    }
                  >
                    {t("creative.openRoomFor")}
                  </Button>
                </li>
              ))}
            </ul>
          </FormDialog>
        </>
      )}
    </div>
  );
}
