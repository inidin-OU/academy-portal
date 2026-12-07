/**
 * A project kit's CSV export: the packing list for the whole class, or the shipping list with the
 * participants' postal addresses. Its own part because every address read is put on record here.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { textLocales, type PostalAddress } from "@academy/contracts";
import { notFound } from "../../../errors.js";
import { creativeActor, creativeEvent, withCreative } from "../access.js";
import { loadKitVersion, packingList, selfSourced } from "./kit-versions.js";
import { participants } from "./project-kit.js";
import { ProjectId, project, type ClassroomContext } from "./shared.js";

export const ExportQuery = z.object({ kind: z.enum(["packing", "shipping"]), lang: z.enum(textLocales).default("en") });

export const CSV_HEADERS = {
  packing: {
    en: ["Item", "Quantity", "Unit"],
    de: ["Material", "Menge", "Einheit"],
    fr: ["Matériel", "Quantité", "Unité"],
    es: ["Material", "Cantidad", "Unidad"],
    it: ["Materiale", "Quantità", "Unità"],
    et: ["Materjal", "Kogus", "Ühik"],
  },
  shipping: {
    en: ["Name", "Address", "Address line 2", "Postal code", "City", "Country", "Status"],
    de: ["Name", "Adresse", "Adresszusatz", "PLZ", "Ort", "Land", "Status"],
    fr: ["Nom", "Adresse", "Complément", "Code postal", "Ville", "Pays", "Statut"],
    es: ["Nombre", "Dirección", "Dirección 2", "Código postal", "Ciudad", "País", "Estado"],
    it: ["Nome", "Indirizzo", "Indirizzo 2", "CAP", "Città", "Paese", "Stato"],
    et: ["Nimi", "Aadress", "Aadressi teine rida", "Postiindeks", "Linn", "Riik", "Staatus"],
  },
} as const;
export const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  // Spreadsheets run cells that start like a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One participant's row of the shipping list: the address if they gave one, else just their name. */
function shippingLine(
  a: PostalAddress | null,
  x: { id: string; name: string | null },
  statuses: Map<string, string>,
): unknown[] {
  return [
    a?.name ?? x.name ?? "",
    a?.line1 ?? "",
    a?.line2 ?? "",
    a?.postalCode ?? "",
    a?.city ?? "",
    a?.country ?? "",
    statuses.get(x.id) ?? "open",
  ];
}

export function registerKitExport(app: FastifyInstance, { sql, authed, unseal }: ClassroomContext) {
  /** Packing list for the whole class, or the shipping list with addresses (every address read is on record). */
  app.get("/v1/creative/spaces/:id/projects/:projectId/kit/export", authed, async (req, reply) => {
    const { id, projectId } = ProjectId.parse(req.params);
    const q = ExportQuery.parse(req.query);
    const actor = await creativeActor(sql, req.user);
    const { kit, people, statuses } = await withCreative(sql, actor, async (tx) => {
      const { space, project: p } = await project(tx, id, projectId, true);
      if (!p.kitVersionId) throw notFound("kit");
      const kit = await loadKitVersion(tx, p.kitVersionId);
      if (!kit) throw notFound("kit");
      if (kit.delivery === "self" && q.kind === "shipping") throw selfSourced();
      const statuses = await tx<
        { memberId: string; status: string }[]
      >`select member_id, status from creative_kit_packages where project_id = ${projectId}`;
      await creativeEvent(tx, actor, space, `kit.export.${q.kind}`, projectId);
      return {
        kit,
        people: await participants(tx, id),
        statuses: new Map(statuses.map((s) => [s.memberId, s.status])),
      };
    });
    const lines: unknown[][] = [[...CSV_HEADERS[q.kind][q.lang]]];
    if (q.kind === "packing")
      for (const line of packingList(kit.items, people.length)) lines.push([line.name, line.quantity, line.unit]);
    else {
      const accountIds = people.flatMap((x) => (x.accountId ? [x.accountId] : []));
      const sealed = accountIds.length
        ? await sql<{ accountId: string; sealed: string }[]>`
        select account_id, sealed from account_addresses where account_id in ${sql(accountIds)}`
        : [];
      const byAccount = new Map(sealed.map((s) => [s.accountId, s.sealed]));
      if (sealed.length)
        await sql`insert into account_address_reads ${sql(
          sealed.map((s) => ({
            accountId: s.accountId,
            tenantId: actor.tenantId,
            readerUserId: actor.userId,
            purpose: "kit_export",
            projectId,
          })),
        )}`;
      for (const x of people) {
        const s = x.accountId ? byAccount.get(x.accountId) : undefined;
        const a = s ? unseal(s) : null;
        lines.push(shippingLine(a, x, statuses));
      }
    }
    reply
      .header("Content-Type", "text/csv; charset=utf-8")
      .header("Content-Disposition", `attachment; filename="kit-${q.kind}-${projectId.slice(0, 8)}.csv"`);
    return "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
  });
}
