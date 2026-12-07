import { z } from "zod";
import type { Sql } from "../../db/client.js";
import { recordNotification } from "../notifications/notify.js";

/**
 * Security findings of an organisation's own lab images (ADR 0528; plan "Images und Sicherheitswache", E2). The
 * console's security watch hands an organisation's open findings to the portal (platform job lab_image_findings),
 * as it saw them last: they replace what was here. The organisation's administrators find a notification for each
 * image with a high or critical finding that wasn't there before, and Manage → Lab images shows them all.
 */

const Severity = z.enum(["critical", "high", "medium", "low", "unknown"]);

const Finding = z
  .object({
    image: z.string().min(1).max(40),
    version: z.number().int().min(1),
    advisory: z.string().min(1).max(200),
    package: z.string().min(1).max(300),
    installed: z.string().min(1).max(120),
    severity: Severity,
    summary: z.string().max(500).default(""),
    fixed: z.array(z.string().max(120)).max(20).default([]),
    firstSeenAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const Payload = z.object({ tenantId: z.uuid(), findings: z.array(Finding).max(5000) }).strict();

export type OrgImageFinding = z.infer<typeof Finding>;

/** The platform job `lab_image_findings` (docs/platform-jobs.md): the organisation's open findings, replacing the last. */
export async function orgImageFindingsJob(sql: Sql, payload: unknown): Promise<Record<string, unknown>> {
  const { tenantId, findings } = Payload.parse(payload);
  const notified = await sql.begin(async (tx) => {
    const [tenant] = await tx<{ id: string }[]>`select id from tenants where id = ${tenantId}`;
    if (!tenant) return -1;
    const before = await tx<{ key: string }[]>`
      select image_key || '|' || version_number || '|' || advisory || '|' || package as key
      from lab_image_findings where tenant_id = ${tenantId}`;
    const known = new Set(before.map((b) => b.key));
    await tx`delete from lab_image_findings where tenant_id = ${tenantId}`;
    if (findings.length)
      await tx`
        insert into lab_image_findings (tenant_id, image_key, version_number, advisory, package, installed, severity,
          summary, fixed, first_seen_at)
        select ${tenantId}, f.image, f.version, f.advisory, f.package, f.installed, f.severity, f.summary, f.fixed,
          f."firstSeenAt"
        from jsonb_to_recordset(${JSON.stringify(findings)}::text::jsonb) as f(image text, version int, advisory text,
          package text, installed text, severity text, summary text, fixed text[], "firstSeenAt" timestamptz)`;
    // A notification per image with a new high or critical finding, to each administrator of the organisation.
    const fresh = [
      ...new Set(
        findings
          .filter(
            (f) =>
              (f.severity === "critical" || f.severity === "high") &&
              !known.has(`${f.image}|${f.version}|${f.advisory}|${f.package}`),
          )
          .map((f) => f.image),
      ),
    ];
    if (!fresh.length) return 0;
    const admins = await tx<{ id: string }[]>`
      select id from users where tenant_id = ${tenantId} and roles && array['global_admin', 'org_admin']
        and erased_at is null and suspended_at is null`;
    for (const image of fresh)
      for (const a of admins)
        await recordNotification(tx, {
          tenantId,
          userId: a.id,
          kind: "lab_image_security",
          data: { verdict: null, title: image, courseTitle: null, path: "/admin/lab-images" },
        });
    return fresh.length * admins.length;
  });
  if (notified < 0) return { kept: 0, notified: 0, gone: true };
  return { kept: findings.length, notified };
}

/** The organisation's open findings per image key, worst first, for Manage → Lab images. */
export async function findingsByImage(sql: Sql, tenantId: string) {
  const rows = await sql<
    {
      imageKey: string;
      versionNumber: number;
      advisory: string;
      package: string;
      installed: string;
      severity: z.infer<typeof Severity>;
      summary: string;
      fixed: string[];
      firstSeenAt: Date;
    }[]
  >`
    select image_key, version_number, advisory, package, installed, severity, summary, fixed, first_seen_at
    from lab_image_findings where tenant_id = ${tenantId}
    order by array_position(array['critical', 'high', 'medium', 'low', 'unknown'], severity), image_key, advisory`;
  const out = new Map<string, Omit<(typeof rows)[number], "imageKey" | "firstSeenAt">[]>();
  for (const { imageKey, firstSeenAt: _seen, ...f } of rows) out.set(imageKey, [...(out.get(imageKey) ?? []), f]);
  return out;
}
