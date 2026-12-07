import type { FastifyInstance } from "fastify";
import { SaveLiveNoteRequest, type LiveNote, type RichNode } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { parseBody } from "../../errors.js";
import { visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { IdParams } from "./schemas.js";

const F_NOTE = "live_notes.doc";

/** My own notes in a session, sealed with the organisation's key. */
export function notesRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, keyring, authed } = c;

  /** My notes in the session (also after it ended); only I see them. */
  app.get("/v1/live-sessions/:id/notes", authed, async (req): Promise<{ note: LiveNote | null }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await visible(tx, user, id);
      const [row] = await tx<
        { doc: unknown; updatedAt: Date }[]
      >`select doc, updated_at from live_notes where session_id = ${id} and user_id = ${user.sub}`;
      if (!row) return { note: null };
      return {
        note: {
          doc: await keyring.openJson<RichNode>(tx, user.tid, F_NOTE, row.doc),
          updatedAt: row.updatedAt.toISOString(),
        },
      };
    });
  });

  app.put("/v1/live-sessions/:id/notes", authed, async (req): Promise<{ note: LiveNote }> => {
    const { id } = IdParams.parse(req.params);
    const { doc } = parseBody(SaveLiveNoteRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await visible(tx, user, id);
      const sealed = tx.json(await keyring.sealJson(tx, user.tid, F_NOTE, doc));
      const [row] = await tx<{ updatedAt: Date }[]>`
        insert into live_notes (tenant_id, session_id, user_id, doc) values (${user.tid}, ${id}, ${user.sub}, ${sealed})
        on conflict (session_id, user_id) do update set doc = excluded.doc, updated_at = now()
        returning updated_at
      `;
      return { note: { doc, updatedAt: row!.updatedAt.toISOString() } };
    });
  });
}
