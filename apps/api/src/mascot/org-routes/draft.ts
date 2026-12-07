/**
 * A folder's upload into a draft of the organisation's set: started, taken live in one step, or dropped. Its own part
 * of the organisation mascot's routes.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../compliance/audit.js";
import { HttpError } from "../../errors.js";
import { dropOtherVersions, emptySet, newVersion, storeVersion } from "../own-set.js";
import { noSet, type Row } from "./common.js";
import type { OrgMascotContext } from "./context.js";
import { rightsInBody } from "./request.js";

/** What taking the draft live sends: the files skipped and the rights confirmed. */
const Finish = z.object({ skipped: z.array(z.string().max(200)).max(1000).default([]), rights: z.unknown() }).strict();

/** The draft started, taken live and dropped, in the registrar's order. */
export function registerDraft(app: FastifyInstance, { editors, notSingle, edit }: OrgMascotContext): void {
  /** A folder's upload starts: a draft with the live set's files, changed slot by slot, live at the end. */
  app.post("/v1/admin/organisation/mascot/draft", editors, async (req) => {
    await notSingle();
    rightsInBody(req.body);
    return edit(req, true, async (tx) => {
      const tenantId = req.user.tid;
      const [r] = await tx<Row[]>`select manifest, version from tenant_mascot where tenant_id = ${tenantId} for update`;
      if (!r) throw noSet();
      const version = newVersion();
      // A draft before it goes: at most the live set and one draft.
      await tx`update tenant_mascot set pending_manifest = null, pending_version = null where tenant_id = ${tenantId}`;
      await dropOtherVersions(tx, tenantId);
      const m = await storeVersion(tx, tenantId, {
        target: version,
        from: r.version,
        manifest: r.manifest ?? emptySet(),
        fresh: [],
      });
      await tx`update tenant_mascot set pending_manifest = ${tx.json({ ...m, draft: { slots: [], speech: [] } } as never)}, pending_version = ${version},
        pending_rights_by = ${req.user.sub}, pending_rights_at = now(), updated_by = ${req.user.sub}, updated_at = now() where tenant_id = ${tenantId}`;
    });
  });

  /** The draft goes live in one step; one log entry for the whole folder. */
  app.post("/v1/admin/organisation/mascot/draft/live", { ...editors, bodyLimit: 256 * 1024 }, async (req) => {
    await notSingle();
    rightsInBody(req.body);
    const { skipped } = Finish.parse(req.body ?? {});
    return edit(req, true, async (tx) => {
      const tenantId = req.user.tid;
      const [r] = await tx<
        Row[]
      >`select version, pending_manifest, pending_version from tenant_mascot where tenant_id = ${tenantId} for update`;
      if (!r?.pendingManifest?.draft || !r.pendingVersion)
        throw new HttpError(409, "mascot_no_draft", "start the folder's upload first");
      const { draft, ...base } = r.pendingManifest;
      if (!draft.slots.length && !draft.speech.length)
        throw new HttpError(400, "mascot_draft_empty", "no picture of the folder was taken");
      const m = await storeVersion(tx, tenantId, {
        target: r.pendingVersion,
        from: r.pendingVersion,
        manifest: base,
        fresh: [],
      });
      await tx`update tenant_mascot set manifest = ${tx.json(m as never)}, version = pending_version, pending_manifest = null, pending_version = null,
        rights_by = ${req.user.sub}, rights_at = now(), pending_rights_by = null, pending_rights_at = null, updated_by = ${req.user.sub}, updated_at = now()
        where tenant_id = ${tenantId}`;
      await dropOtherVersions(tx, tenantId);
      await audit(tx, {
        tenantId,
        actorId: req.user.sub,
        action: "organisation.mascot_folder_uploaded",
        details: {
          version: r.pendingVersion,
          slots: [...draft.slots].sort(),
          speech: [...draft.speech].sort(),
          skipped: skipped.slice(0, 100),
          skippedCount: skipped.length,
          rightsConfirmed: true,
        },
      });
    });
  });

  /** The draft is dropped; the live set stays. */
  app.delete("/v1/admin/organisation/mascot/draft", editors, async (req) => {
    await notSingle();
    return edit(req, false, async (tx) => {
      const tenantId = req.user.tid;
      const [r] = await tx<
        Row[]
      >`select pending_manifest, pending_version from tenant_mascot where tenant_id = ${tenantId} for update`;
      if (!r?.pendingManifest?.draft || !r.pendingVersion) return;
      await tx`update tenant_mascot set pending_manifest = null, pending_version = null, pending_rights_by = null, pending_rights_at = null,
        updated_by = ${req.user.sub}, updated_at = now() where tenant_id = ${tenantId}`;
      await dropOtherVersions(tx, tenantId);
      await audit(tx, {
        tenantId,
        actorId: req.user.sub,
        action: "organisation.mascot_draft_dropped",
        details: { version: r.pendingVersion },
      });
    });
  });
}
