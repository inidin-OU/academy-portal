/** What a session has prepared to show on its stage, and whether something may go on it. */
import type { LiveMaterial, LiveMaterialKind } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";

/** Course item types that can be shown on the stage. */
export const PRESENTABLE_ITEMS = ["video", "presentation", "reading", "live_recording", "diagram"];

/** What was prepared for a session, in order; references deleted since drop out. */
export async function materials(tx: Tx, sessionId: string): Promise<LiveMaterial[]> {
  const rows = await tx<
    {
      kind: LiveMaterialKind;
      refId: string;
      title: string | null;
      slides: number | null;
      durationMs: number | null;
      elements: number | null;
      nodes: number | null;
      itemType: string | null;
      module: string | null;
    }[]
  >`
    select m.kind, m.ref_id,
      coalesce(p.title, v.title, v.original_filename, w.title, d.title, lo.title) as title,
      case when p.kind = 'pdf' then jsonb_array_length(p.pages) when p.id is not null then coalesce(jsonb_array_length(p.deck -> 'path'), 0) end as slides,
      v.duration_ms,
      case when w.id is not null then (
        select count(*)::int from jsonb_array_elements(w.scene -> 'elements') e where coalesce((e ->> 'isDeleted')::boolean, false) = false
      ) end as elements,
      jsonb_array_length(d.doc -> 'nodes') as nodes,
      lo.type as item_type, cm.title as module
    from live_session_materials m
    left join presentations p on m.kind = 'presentation' and p.id = m.ref_id
    left join video_assets v on m.kind = 'video' and v.id = m.ref_id
    left join whiteboards w on m.kind = 'whiteboard' and w.id = m.ref_id
    left join diagrams d on m.kind = 'diagram' and d.id = m.ref_id
    left join learning_objects lo on m.kind = 'item' and lo.id = m.ref_id
    left join course_modules cm on cm.id = lo.module_id
    where m.session_id = ${sessionId}
    order by m.position
  `;
  return rows
    .filter((r) => r.title !== null)
    .map((r) => ({
      kind: r.kind,
      id: r.refId,
      title: r.title!,
      ...(r.kind === "presentation" ? { slides: r.slides ?? 0 } : {}),
      ...(r.kind === "video" ? { durationMs: r.durationMs } : {}),
      ...(r.kind === "whiteboard" ? { elements: r.elements ?? 0 } : {}),
      ...(r.kind === "diagram" ? { nodes: r.nodes ?? 0 } : {}),
      ...(r.kind === "item" ? { itemType: r.itemType ?? "", module: r.module ?? "" } : {}),
    }));
}

/**
 * Whether there is such a thing to prepare: a presentation, a Studio recording, a board, a diagram, a presentable
 * course item.
 */
export async function materialExists(tx: Tx, kind: LiveMaterialKind, id: string): Promise<boolean> {
  const rows =
    kind === "presentation"
      ? await tx`select 1 from presentations where id = ${id}`
      : kind === "video"
        ? await tx`select 1 from video_assets where id = ${id} and kind = 'video'`
        : kind === "whiteboard"
          ? await tx`select 1 from whiteboards where id = ${id}`
          : kind === "diagram"
            ? await tx`select 1 from diagrams where id = ${id}`
            : await tx`select 1 from learning_objects where id = ${id} and type in ${tx(PRESENTABLE_ITEMS)}`;
  return rows.length > 0;
}

/** Whether it may go on the stage: prepared, or an item of the session's course. */
export async function prepared(
  tx: Tx,
  sessionId: string,
  courseId: string | null,
  kind: LiveMaterialKind,
  id: string,
): Promise<boolean> {
  const [hit] =
    await tx`select 1 from live_session_materials where session_id = ${sessionId} and kind = ${kind} and ref_id = ${id}`;
  if (hit) return true;
  if (kind !== "item" || !courseId) return false;
  const [inCourse] = await tx`
    select 1 from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = ${id} and m.course_id = ${courseId}
  `;
  return !!inCourse;
}
