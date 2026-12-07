// The creative space's home parts: who teaches here, the header's buttons, the rooms and canvases tabs, and one's
// canvases across the class rooms, as plain render functions and one small component.
import Link from "next/link";
import type { CreativeAccess, CreativeCanvasEntry, CreativeScope, CreativeSpace } from "@academy/contracts";
import { Badge, Button, buttonClass, Card } from "@/components/ui";
import { TabBar } from "@/components/tabs";
import { useI18n } from "@/lib/i18n";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** Whether the person teaches in this space: it is on, they take part, and they may teach in the organisation. */
export const teachesIn = (access: CreativeAccess | null, scope: CreativeScope) =>
  !!access && access.enabled && access.canParticipate && scope === "organisation" && access.canTeach;

/** The header's buttons: the material kits and opening a room (trainers), and the settings (managers). */
export function headerButtons(
  t: T,
  {
    access,
    teaches,
    setDialog,
  }: { access: CreativeAccess; teaches: boolean; setDialog: (d: "settings" | "room") => void },
) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {teaches && (
        <Link href="/material-kits" className={buttonClass("ghost")}>
          {t("creative.kits.manageTitle")} →
        </Link>
      )}
      {teaches && <Button onClick={() => setDialog("room")}>{t("creative.openRoom")}</Button>}
      {access.canManage && (
        <Button variant="secondary" onClick={() => setDialog("settings")}>
          {t("creative.settingsButton")}
        </Button>
      )}
    </div>
  );
}

/** What the rooms and canvases tabs show. */
export interface RoomsOf {
  teaches: boolean;
  listed: CreativeSpace[];
  classRooms: CreativeSpace[];
  shownTab: "rooms" | "canvases";
  setTab: (tab: "rooms" | "canvases") => void;
  canvases: CreativeCanvasEntry[];
  archived: boolean;
  setArchived: (archived: boolean) => void;
}

/** The rooms (archived ones on request) and, with class rooms, one's canvases in them. */
export function roomsElement(
  t: T,
  { teaches, listed, classRooms, shownTab, setTab, canvases, archived, setArchived }: RoomsOf,
) {
  return (
    <>
      {!teaches && <p className="text-sm text-slate-500">{t("creative.roomsFromClasses")}</p>}
      <TabBar
        tabs={[
          { id: "rooms" as const, label: `${t("creative.mySpaces")} (${listed.length})` },
          ...(classRooms.length ? [{ id: "canvases" as const, label: t("creative.canvasPreview.myCanvases") }] : []),
        ]}
        value={shownTab}
        onChange={setTab}
      />
      {shownTab === "canvases" ? (
        <MyCanvases rooms={classRooms} canvases={canvases} />
      ) : (
        <>
          <label className="flex items-center justify-end gap-2 text-sm">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            {t("creative.showArchived")}
          </label>
          {listed.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-500">{t("creative.empty")}</p>
            </Card>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2">
              {listed.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/creative/${s.id}`}
                    className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-brand-500"
                  >
                    <Card className="h-full transition hover:border-teal-400">
                      <div className="flex flex-wrap gap-2">
                        <Badge>{t(`creative.kinds.${s.kind}`)}</Badge>
                        {s.status === "archived" && <Badge>{t("creative.archived")}</Badge>}
                        {s.membershipStatus === "invited" && <Badge tone="amber">{t("creative.invitation")}</Badge>}
                      </div>
                      <h3 className="mt-3 font-semibold">{s.title}</h3>
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-sm text-slate-500">{s.description}</p>
                      <p className="mt-4 text-xs text-slate-500">
                        {t(`creative.roles.${s.myRole}`)} · {s.memberCount} {t("creative.members")}
                      </p>
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/**
 * One's canvases across all class rooms (ADR 0099): per class one's own, the class's and one's
 * groups'. A room without canvases yet still offers one's own, made when it is opened.
 */
function MyCanvases({ rooms, canvases }: { rooms: CreativeSpace[]; canvases: CreativeCanvasEntry[] }) {
  const { t } = useI18n();
  if (!rooms.length) return null;
  const link = "rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:border-teal-400 dark:border-slate-700";
  return (
    <section className="space-y-3">
      <ul className="grid gap-3 md:grid-cols-2">
        {rooms.map((room) => {
          const here = canvases.filter((c) => c.spaceId === room.id);
          return (
            <li key={room.id}>
              <Card className="h-full space-y-2">
                <h3 className="font-semibold">{room.className ?? room.title}</h3>
                <div className="flex flex-wrap gap-2">
                  {["owner", "trainer", "student"].includes(room.myRole) && (
                    <Link className={link} href={`/creative/${room.id}?canvas=mine`}>
                      {t("creative.canvasPreview.mine")}
                    </Link>
                  )}
                  {here.some((c) => c.role === "class" && !c.boardKind) && (
                    <Link className={link} href={`/creative/${room.id}?canvas=class`}>
                      {t("creative.canvasPreview.classCanvas")}
                    </Link>
                  )}
                  {here
                    .filter((c) => c.boardKind)
                    .map((c) => (
                      <Link key={c.id} className={link} href={`/creative/${room.id}?canvas=${c.id}`}>
                        {c.boardTitle}{" "}
                        <span className="text-xs text-slate-500">
                          · {t(`creative.canvasPreview.kinds.${c.boardKind!}`)}
                        </span>
                      </Link>
                    ))}
                  {here
                    .filter((c) => c.role === "group")
                    .map((c) => (
                      <Link key={c.id} className={link} href={`/creative/${room.id}?canvas=${c.id}`}>
                        {c.groupName ?? t("creative.canvasPreview.groups")}
                        {c.projectTitle ? ` · ${c.projectTitle}` : ""}
                      </Link>
                    ))}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
