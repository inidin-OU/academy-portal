// The creative room's parts as plain render functions: the waiting page, the header, the invitation, the panels'
// contents and the rail of panel buttons.
import Link from "next/link";
import type { Dispatch, SetStateAction } from "react";
import type { CreativeArtifactKind, CreativeMember, CreativeProject, CreativeSpace } from "@academy/contracts";
import { CreativeProjects } from "@/components/creative/projects";
import { CreativeArtifacts } from "@/components/creative/artifacts";
import { CreativeReviews } from "@/components/creative/reviews";
import { CreativeVariants } from "@/components/creative/variants";
import { CreativeDates } from "@/components/creative/dates";
import { CreativeCommunity } from "@/components/community";
import { Icon } from "@/components/live-room/shell";
import { WorkspaceIcon, type WorkspaceIconName } from "@/components/mentoring/icons";
import { Button, Card, ErrorText } from "@/components/ui";
import type { useI18n } from "@/lib/i18n";
import { Overview } from "./overview";
import type { Panel, usePanel } from "./panels";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

const ICONS: Record<Panel, WorkspaceIconName> = {
  projects: "tasks",
  feedback: "question",
  drafts: "notes",
  dates: "calendar",
  exchange: "chat",
  overview: "layers",
};
const DRAFT_KINDS: CreativeArtifactKind[] = ["whiteboard", "canvas", "document", "mermaid", "file", "link", "protocol"];

/** The room while it loads, or why it could not. */
export function waitingElement(t: T, error: string | null) {
  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <Link href="/creative" className="text-sm font-medium text-brand-600">
        ← {t("creative.title")}
      </Link>
      <ErrorText error={error} />
      {!error && <p>{t("common.loading")}</p>}
    </div>
  );
}

/** What the room's header shows: the room, its class, that it is closed, archived, and the full-screen switch. */
export interface HeaderOf {
  t: T;
  space: CreativeSpace;
  archived: boolean;
  fullscreen: boolean;
  toggleFullscreen: () => void;
}

/** The room's header. */
export function headerElement({ t, space, archived, fullscreen, toggleFullscreen }: HeaderOf) {
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
      <div className="min-w-0">
        <h1 className="truncate font-semibold">{space.title}</h1>
        <p className="text-xs text-slate-500">
          {space.className ? t("creative.room.ofClass", { name: space.className }) : t(`creative.kinds.${space.kind}`)}{" "}
          · {t("creative.room.members", { n: space.memberCount })}
        </p>
      </div>
      <span
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        title={t("creative.room.closedHint")}
      >
        <Icon name="lock" className="size-3.5" />
        {t("creative.room.closed")}
      </span>
      {archived && (
        <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs text-amber-900">
          {t("creative.archived")}
        </span>
      )}
      <span className="grow" />
      <Button variant="secondary" onClick={toggleFullscreen} aria-pressed={fullscreen}>
        {t(fullscreen ? "creative.room.exitFullscreen" : "creative.room.fullscreen")}
      </Button>
    </header>
  );
}

/** The invitation to the room, with its accept button. */
export function invitationElement(
  t: T,
  { busy, archived, accept }: { busy: boolean; archived: boolean; accept: () => void },
) {
  return (
    <div className="p-6">
      <Card className="space-y-4">
        <h2 className="font-semibold">{t("creative.invitation")}</h2>
        <p>{t("creative.invitationHint")}</p>
        <Button disabled={busy || archived} onClick={accept}>
          {t("creative.accept")}
        </Button>
      </Card>
    </div>
  );
}

/** What the panels work with: the room, its members and projects, what is open, and the room's own steps. */
export interface PanelsOf {
  t: T;
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
  projects: CreativeProject[];
  panel: Panel | null;
  shown: (k: Panel) => boolean;
  review: string | null;
  setReview: Dispatch<SetStateAction<string | null>>;
  revision: number;
  setRevision: Dispatch<SetStateAction<number>>;
  opened: { id: string; request: number } | null;
  openArtifact: (artifactId: string) => void;
  openReview: (versionId: string) => void;
  manage: boolean;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  setPanel: ReturnType<typeof usePanel>[1];
  error: string | null;
}

/** The panels opened so far (kept mounted, hidden when another is open). */
export function panelsElement(o: PanelsOf) {
  const { t, token, space, projects, panel, shown, review, setReview, revision, setRevision, opened } = o;
  const { openArtifact, openReview, manage, busy, run, setPanel, error } = o;
  const members = o.members;
  return (
    <>
      {shown("projects") && (
        <div hidden={panel !== "projects"}>
          <CreativeProjects
            token={token}
            space={space}
            members={members}
            onReview={openReview}
            onOpenArtifact={openArtifact}
          />
        </div>
      )}
      {shown("feedback") && (
        <div hidden={panel !== "feedback"} className="space-y-4">
          <CreativeVariants
            token={token}
            spaceId={space.id}
            refresh={revision}
            onOpen={(artifactId) => openArtifact(artifactId)}
            onComplete={() => setRevision((n) => n + 1)}
          />
          <CreativeReviews
            token={token}
            space={space}
            members={members}
            selected={review}
            onSelect={setReview}
            refresh={revision}
            onVariant={() => setRevision((n) => n + 1)}
          />
        </div>
      )}
      {shown("drafts") && (
        <div hidden={panel !== "drafts"}>
          <CreativeArtifacts
            token={token}
            space={space}
            members={members}
            kinds={DRAFT_KINDS}
            createKinds={["protocol"]}
            drafts
            projects={projects}
            heading={{ title: t("creative.room.tabs.drafts"), hint: t("creative.room.hints.drafts") }}
            open={panel === "drafts" ? opened : null}
            onReview={openReview}
            onOpenArtifact={openArtifact}
          />
        </div>
      )}
      {shown("dates") && (
        <div hidden={panel !== "dates"}>
          <CreativeDates token={token} space={space} projects={projects} />
        </div>
      )}
      {space.kind === "class" && shown("exchange") && (
        <div hidden={panel !== "exchange"}>
          <CreativeCommunity token={token} spaceId={space.id} />
        </div>
      )}
      {shown("overview") && (
        <div hidden={panel !== "overview"}>
          <Overview
            token={token}
            space={space}
            members={members}
            projects={projects}
            manage={manage}
            busy={busy}
            run={run}
            onOpen={setPanel}
            error={error}
          />
        </div>
      )}
    </>
  );
}

/** The rail of panel buttons, the canvas's dock and the closed-room lock. */
export function railElement(
  t: T,
  { panels, panel, setPanel }: { panels: Panel[]; panel: Panel | null; setPanel: ReturnType<typeof usePanel>[1] },
) {
  return (
    <nav
      aria-label={t("creative.tabs.label")}
      className="flex w-12 shrink-0 flex-col gap-1 border-l border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-950"
    >
      {panels.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={panel === k}
          title={t(`creative.room.tabs.${k}`)}
          aria-label={t(`creative.room.tabs.${k}`)}
          onClick={() => setPanel(panel === k ? null : k)}
          className={`flex size-10 items-center justify-center rounded-xl transition ${panel === k ? "bg-slate-100 text-teal-700 dark:bg-slate-800 dark:text-teal-300" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
        >
          <WorkspaceIcon name={ICONS[k]} className="size-[18px]" />
        </button>
      ))}
      {/* The canvas puts its states, keeping and sheets here (ADR 0117). */}
      <div id="creative-canvas-dock" className="mt-auto" />
      <span className="flex justify-center p-2 text-slate-400" title={t("creative.room.closedHint")}>
        <Icon name="lock" className="size-4" />
      </span>
    </nav>
  );
}
