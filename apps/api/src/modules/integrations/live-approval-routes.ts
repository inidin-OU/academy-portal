import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import {
  LIVE_PAIRS,
  LiveApprovalParams,
  liveModeOwners,
  SaveLiveApprovalRequest,
  type LiveApprovalsView,
  type LiveApprovalView,
  type LiveMode,
  type LivePairView,
  type LiveProvider,
  type LiveTransferBasis,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, notFound, parseBody } from "../../errors.js";

interface Row {
  provider: LiveProvider;
  mode: LiveMode;
  legalBasis: string;
  dpaReference: string;
  transferBasis: LiveTransferBasis;
  transferDetails: string;
  dataFlows: string;
  reviewOn: string | null;
  recordedByName: string | null;
  recordedAt: Date;
  updatedByName: string | null;
  updatedAt: Date;
}

const toView = (r: Row): LiveApprovalView => ({
  provider: r.provider,
  mode: r.mode,
  legalBasis: r.legalBasis,
  dpaReference: r.dpaReference,
  transferBasis: r.transferBasis,
  transferDetails: r.transferDetails,
  dataFlows: r.dataFlows,
  reviewOn: r.reviewOn,
  recordedBy: r.recordedByName,
  recordedAt: r.recordedAt.toISOString(),
  updatedBy: r.updatedByName,
  updatedAt: r.updatedAt.toISOString(),
});

/** The pairs an organisation records: every live mode that can run on its own provider. */
const ORG_PAIRS = LIVE_PAIRS.filter((p) => liveModeOwners[p.mode].includes("organisation"));

/**
 * Manage → Integrations → AI → approval of the live providers (ADR 0311): an organisation's admins
 * record, for each live mode on the organisation's own provider, the legal basis, the data
 * processing agreement, the transfer basis and the data flows; until they do, the mode is closed
 * for the organisation's people. The platform's entries are recorded in the admin console. Signed in
 * with the admin's own session only: an access token (MCP, the integration API) neither reads nor
 * records them. Every change goes to the organisation's audit log.
 */
export async function liveApprovalRoutes(app: FastifyInstance, { sql, redis }: { sql: Sql; redis: Redis }) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  const own = async (req: FastifyRequest, write: boolean) => {
    if (req.user.via) throw forbidden();
    await limit(redis, `live-approvals:${write ? "w" : "r"}:${req.user.sub}`, write ? 30 : 300, 600);
    return req.user;
  };

  const rows = (tx: Tx) => tx<Row[]>`
    select a.provider, a.mode, a.legal_basis, a.dpa_reference, a.transfer_basis, a.transfer_details, a.data_flows,
      to_char(a.review_on, 'YYYY-MM-DD') as review_on, r.name as recorded_by_name, a.recorded_at, u.name as updated_by_name, a.updated_at
    from live_provider_approvals a
    left join users r on r.id = a.recorded_by
    left join users u on u.id = a.updated_by
  `;

  const view = async (tx: Tx): Promise<LiveApprovalsView> => {
    const found = await rows(tx);
    const pairs: LivePairView[] = ORG_PAIRS.map(({ provider, mode }) => {
      const r = found.find((x) => x.provider === provider && x.mode === mode);
      return { provider, mode, approval: r ? toView(r) : null };
    });
    return { pairs };
  };

  app.get("/v1/admin/live-providers", admins, async (req): Promise<LiveApprovalsView> => {
    const user = await own(req, false);
    return withTenant(sql, { tenantId: user.tid }, view);
  });

  /** Records or changes the entry of one provider and mode; the mode opens at once. */
  app.put("/v1/admin/live-providers/:provider/:mode", admins, async (req): Promise<LiveApprovalsView> => {
    const user = await own(req, true);
    const { provider, mode } = LiveApprovalParams.parse(req.params);
    const body = parseBody(SaveLiveApprovalRequest, req.body);
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [saved] = await tx<{ created: boolean }[]>`
        insert into live_provider_approvals (tenant_id, provider, mode, legal_basis, dpa_reference, transfer_basis, transfer_details, data_flows, review_on, recorded_by, updated_by)
        values (${user.tid}, ${provider}, ${mode}, ${body.legalBasis}, ${body.dpaReference}, ${body.transferBasis}, ${body.transferDetails}, ${body.dataFlows},
          ${body.reviewOn ?? null}, ${user.sub}, ${user.sub})
        on conflict (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), provider, mode) do update set
          legal_basis = excluded.legal_basis, dpa_reference = excluded.dpa_reference, transfer_basis = excluded.transfer_basis,
          transfer_details = excluded.transfer_details, data_flows = excluded.data_flows, review_on = excluded.review_on,
          updated_by = excluded.updated_by, updated_at = now()
        returning (xmax = 0) as created
      `;
      // What was recorded, as it was: the log is the history of the entry (no personal data in it).
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: saved!.created ? "live_provider.recorded" : "live_provider.changed",
        target: `live_provider:${provider}:${mode}`,
        details: { ...body, reviewOn: body.reviewOn ?? null },
      });
      return view(tx);
    });
  });

  /** Removes the entry: the mode closes at once for the organisation's people. */
  app.delete("/v1/admin/live-providers/:provider/:mode", admins, async (req): Promise<LiveApprovalsView> => {
    const user = await own(req, true);
    const { provider, mode } = LiveApprovalParams.parse(req.params);
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const gone =
        await tx`delete from live_provider_approvals where tenant_id = ${user.tid} and provider = ${provider} and mode = ${mode}`;
      if (!gone.count) throw notFound("entry");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "live_provider.removed",
        target: `live_provider:${provider}:${mode}`,
      });
      return view(tx);
    });
  });
}
