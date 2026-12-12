// Loading presentations: their rows, list entries and the signed links to their files and videos.
import {
  featuresOf,
  withoutNotes,
  type CanvasDeck,
  type DeckVideo,
  type Presentation,
  type PresentationKind,
  type PresentationSummary,
  type PresentationUse,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import type { Config } from "../../config.js";
import { signMediaToken } from "../../media/tokens.js";

/** A presentation as the database holds it, with the name of whoever made it. */
export interface PresentationRow {
  id: string;
  tenantId: string;
  kind: PresentationKind;
  title: string;
  fileKey: string | null;
  aiGenerated: boolean;
  pages: { text: string }[];
  deck: CanvasDeck | null;
  createdByName: string | null;
  createdBy: string | null;
  updatedAt: Date;
}
type Row = PresentationRow;

/** The select of presentation rows; a `where` or `order by` follows it. */
export const SELECT = (tx: Tx) => tx`
  select p.id, p.tenant_id, p.kind, p.title, p.file_key, p.ai_generated, p.pages, p.deck, u.name as created_by_name, p.created_by, p.updated_at
  from presentations p left join users u on u.id = p.created_by
`;

/** A presentation in a list: its kind, size, features and the course items that show it. */
export const toSummary = (r: Row, usedIn: PresentationUse[], videosMade = 0): PresentationSummary => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  slideCount: r.kind === "pdf" ? r.pages.length : (r.deck?.path.length ?? 0),
  hasFile: r.fileKey !== null,
  ...(r.aiGenerated ? { aiGenerated: true } : {}),
  createdBy: r.createdByName,
  updatedAt: r.updatedAt.toISOString(),
  usedIn,
  features: featuresOf(r.kind, r.deck, videosMade),
});

/**
 * The Studio recordings on a deck's slides, with their streams under short-lived signed addresses:
 * whoever may see the presentation may play what is on it. Only recordings of its own organisation.
 */
export async function deckVideos(tx: Tx, config: Config, deck: CanvasDeck | null): Promise<Record<string, DeckVideo>> {
  const ids = [...new Set((deck?.items ?? []).flatMap((i) => (i.type === "media" && i.asset ? [i.asset] : [])))];
  if (!ids.length) return {};
  const rows = await tx<
    {
      id: string;
      tenantId: string;
      title: string | null;
      status: string;
      hlsKey: string | null;
      thumbnailKey: string | null;
      transcribe: boolean;
      steps: string[] | null;
      revoked: boolean;
    }[]
  >`
    select v.id, v.tenant_id, v.title, v.status, v.hls_key, v.thumbnail_key, v.transcribe, v.likeness_revoked_at is not null as revoked,
      (select j.completed_steps from media_jobs j where j.video_asset_id = v.id order by j.created_at desc limit 1) as steps
    from video_assets v where v.id in ${tx(ids)}
  `;
  return Object.fromEntries(
    rows.map((v) => {
      // A video of a person who revoked their consent doesn't play (ADR 0315).
      const token = v.status === "ready" && !v.revoked ? signMediaToken(config.keys.media, v.id, v.tenantId) : null;
      const preparing = v.status === "queued" || v.status === "processing";
      return [
        v.id,
        {
          title: v.title,
          status: v.status,
          ...(preparing ? preparation(v.steps ?? [], v.transcribe) : { progress: null, step: null }),
          playbackUrl: token && v.hlsKey ? `/v1/media/${token}/hls/master.m3u8` : null,
          posterUrl: token && v.thumbnailKey ? `/v1/media/${token}/thumb.jpg` : null,
        },
      ];
    }),
  );
}

/** How long each step of the Studio's preparation takes, roughly: turning it into a stream is most of it. */
const STEP_WEIGHT: Record<string, number> = {
  probe: 3,
  transcode: 62,
  thumbnail: 3,
  waveform: 4,
  transcript: 25,
  finalize: 3,
};

/** How far a recording's preparation is (0–99 until it is ready) and the step it is at, from the steps done. */
function preparation(done: string[], transcribe: boolean): { progress: number; step: string } {
  const steps = Object.keys(STEP_WEIGHT).filter((s) => transcribe || s !== "transcript");
  const total = steps.reduce((n, s) => n + STEP_WEIGHT[s]!, 0);
  const finished = steps.filter((s) => done.includes(s)).reduce((n, s) => n + STEP_WEIGHT[s]!, 0);
  return {
    progress: Math.min(99, Math.round((finished / total) * 100)),
    step: steps.find((s) => !done.includes(s)) ?? "finalize",
  };
}

/** How a presentation is shown: `learner` without speaker notes, with the deck's videos and how many were made of it. */
export interface PresentationViewOptions {
  learner?: boolean;
  videos?: Record<string, DeckVideo>;
  videosMade?: number;
}

/** A presentation as a viewer gets it: files under short-lived signed addresses; `learner`: without speaker notes. */
export function presentationView(
  config: Config,
  r: Row,
  usedIn: PresentationUse[],
  { learner = false, videos = {}, videosMade = 0 }: PresentationViewOptions = {},
): Presentation {
  const token = signMediaToken(config.keys.media, r.id, r.tenantId, 4 * 3600, "presentation");
  const deck = r.deck && learner ? withoutNotes(r.deck) : r.deck;
  return {
    ...toSummary({ ...r, deck }, usedIn, videosMade),
    deck,
    pages: r.pages,
    fileUrl: r.fileKey ? `/v1/presentation-files/${token}/deck.pdf` : null,
    imageBase: `/v1/presentation-files/${token}/img/`,
    videos,
  };
}

/** One presentation of the organisation, or undefined. */
export async function loadPresentation(tx: Tx, id: string): Promise<Row | undefined> {
  const [r] = await tx<Row[]>`${SELECT(tx)} where p.id = ${id}`;
  return r;
}

/** Learners see a presentation only through an item of a published course they may take. */
export async function learnerMaySee(tx: Tx, userId: string, id: string): Promise<boolean> {
  const [ok] = await tx`
    select 1 from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
    where lo.type = 'presentation' and lo.content ->> 'presentationId' = ${id}
      and c.status = 'published' and course_access(c.id, ${userId})
    limit 1
  `;
  return Boolean(ok);
}
