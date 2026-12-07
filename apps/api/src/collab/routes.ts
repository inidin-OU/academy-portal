/** The collaborative documents' WebSocket: its sign-in frame, then the document's updates. */
import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { z } from "zod";
import type { CollabServerFrame, HubRole } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Claims } from "../auth/plugin.js";
import { socketClaims, type SocketAuthDeps } from "../auth/socket-auth.js";
import { hubRole } from "../modules/hubs/access.js";
import type { CollabServer, DocMeta } from "./server.js";

const AUTH_TIMEOUT_MS = 5_000;
const Params = z.object({ docId: z.uuid() });
/** `dpop`: the learning app's proof of its device key for GET <api>/v1/collab/<docId> (ADR 0388). */
const AuthFrame = z.object({ op: z.literal("auth"), token: z.string(), dpop: z.string().max(4096).optional() });

/** The first frame's JSON, or undefined: text that isn't JSON is no auth frame (4401), not an error of ours. */
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** WebSocket endpoint for collaborative documents; see `COLLAB_MSG_*` in @academy/contracts. */
export async function collabRoutes(
  app: FastifyInstance,
  { sql, collab, redis, apiUrl, cellId }: { sql: Sql; collab: CollabServer } & Omit<SocketAuthDeps, "sql">,
) {
  const deps: SocketAuthDeps = { sql, redis, apiUrl, cellId };
  app.get("/v1/collab/:docId", { websocket: true }, (socket: WebSocket, req) => {
    const params = Params.safeParse(req.params);
    if (!params.success) return socket.close(4404, "unknown document");
    const docId = params.data.docId;
    const send = (frame: CollabServerFrame) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(frame));
    const timer = setTimeout(() => socket.close(4401, "authentication timeout"), AUTH_TIMEOUT_MS);

    socket.once("message", async (data: Buffer, isBinary: boolean) => {
      clearTimeout(timer);
      try {
        const frame = isBinary ? null : AuthFrame.safeParse(parsed(data.toString())).data;
        if (!frame) return socket.close(4401, "send an auth frame first");
        // The web app's session, or the learning app's token for the organisation (ADR 0381) with a proof of its key (ADR 0388).
        const auth = await socketClaims(app, req, frame, deps, { path: `/v1/collab/${docId}`, scope: "learn:write" });
        if (!auth.ok) return socket.close(4401, auth.reason);
        const claims: Claims = auth.claims;
        if (claims.kind === "account" || !claims.tid) return socket.close(4401, "no organisation");
        // Acting as the person: documents of a mentoring workspace only show to its two members.
        const found = await withTenant(sql, { tenantId: claims.tid, userId: claims.sub }, async (tx) => {
          const [doc] = await tx<(DocMeta & { mentoringWorkspaceId: string | null; labProjectId: string | null })[]>`
            select id, tenant_id, hub_id, kind, title, mentoring_workspace_id, lab_project_id from collab_docs where id = ${docId}
          `;
          if (!doc) return null;
          const { mentoringWorkspaceId, labProjectId, ...meta } = doc;
          // A shared lab project (ADR 0107): its owner and editors write, viewers follow.
          if (labProjectId) {
            const [p] = await tx<{ role: HubRole }[]>`
              select case when p.owner_id = ${claims.sub} then 'owner' else m.role end as role
              from lab_projects p left join lab_project_members m on m.project_id = p.id and m.user_id = ${claims.sub}
              where p.id = ${labProjectId} and (p.owner_id = ${claims.sub} or m.user_id is not null)
            `;
            return p ? { doc: meta, role: p.role } : null;
          }
          if (mentoringWorkspaceId) {
            const [w] = await tx<{ status: string }[]>`
              select status from mentoring_workspaces where id = ${mentoringWorkspaceId} and ${claims.sub} in (mentor_id, mentee_id)
            `;
            // Both write while the mentoring runs; an archived one is read-only.
            return w ? { doc: meta, role: (w.status === "active" ? "editor" : "viewer") as HubRole } : null;
          }
          return { doc: meta, role: meta.hubId ? await hubRole(tx, claims, meta.hubId) : null };
        });
        if (!found?.role) {
          send({ op: "error", code: "not_found", message: "document not found" });
          return socket.close(4404, "document not found");
        }
        // Attach first so no client frame can arrive before the handlers exist.
        await collab.attach(socket, found.doc, found.role);
        const stopWatching = auth.watch(() => socket.close(4401, "session ended"));
        socket.once("close", stopWatching);
        send({ op: "ready", role: found.role, docId });
      } catch (err) {
        app.log.error({ err }, "collab connection failed");
        socket.close(1011, "internal error");
      }
    });
  });
}
