import { textLocale, type Locale, type OrganisationMascotBlock, type TextLocale } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";

/**
 * The platform's blocks on an organisation's own mascot (ADR 0375, amending ADR 0370), in
 * tenant_mascot_blocks (migration 0416). The platform's administrators block and lift in the admin
 * console; nothing of the organisation's set is removed or changed. Here the portal only reads them:
 * - a blocked set: the organisation's people see the operator's figure while the block lasts (its
 *   choice stays "own");
 * - a blocked slot or speech loop: missing from the set its people see, so it falls back within the
 *   set, then on the neutral figure (never on the operator's, ADR 0370 §7);
 * - the files of what is blocked are served to nobody of the organisation.
 * The block's statement of reasons is mailed by the notices' sweep (item kind
 * "organisation_mascot"); a lift is mailed by sweepMascotLifts (block-notices.ts).
 */

export type BlockPart = "set" | "slot" | "speech";

/** The blocks in force on one organisation's set. */
export interface MascotBlocks {
  set: boolean;
  slots: Set<string>;
  speech: Set<string>;
}

export const NO_BLOCKS: MascotBlocks = { set: false, slots: new Set(), speech: new Set() };
export const anyBlock = (b: MascotBlocks) => b.set || b.slots.size > 0 || b.speech.size > 0;

/** The blocks in force, read as the organisation (inside its transaction). */
export async function blocksInForce(tx: Tx, tenantId: string): Promise<MascotBlocks> {
  const rows = await tx<{ part: BlockPart; key: string }[]>`
    select part, key from tenant_mascot_blocks where tenant_id = ${tenantId} and lifted_at is null`;
  if (!rows.length) return NO_BLOCKS;
  return {
    set: rows.some((r) => r.part === "set"),
    slots: new Set(rows.filter((r) => r.part === "slot").map((r) => r.key)),
    speech: new Set(rows.filter((r) => r.part === "speech").map((r) => r.key)),
  };
}

interface BlockableManifest {
  stills?: Record<string, { files?: Record<string, unknown>; png?: Record<string, unknown> } | undefined>;
  speech?: { variant?: unknown; files?: Record<string, { webm?: unknown; sprite?: unknown } | undefined> }[];
}

/** The set as its people get it: without its blocked slots and speech loops. */
export function withoutBlocked<M extends BlockableManifest>(m: M, b: MascotBlocks): M {
  if (!b.slots.size && !b.speech.size) return m;
  const stills = Object.fromEntries(Object.entries(m.stills ?? {}).filter(([slot]) => !b.slots.has(slot)));
  const speech = (m.speech ?? []).filter((v) => !(typeof v?.variant === "string" && b.speech.has(v.variant)));
  return { ...m, stills, speech };
}

/** The names of the files of the blocked slots and speech loops of a manifest. */
export function blockedFiles(m: BlockableManifest, b: MascotBlocks): Set<string> {
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string") out.add(v);
  };
  for (const [slot, s] of Object.entries(m.stills ?? {})) {
    if (!b.slots.has(slot) || !s) continue;
    for (const n of Object.values(s.files ?? {})) add(n);
    for (const n of Object.values(s.png ?? {})) add(n);
  }
  for (const v of m.speech ?? []) {
    if (!(typeof v?.variant === "string" && b.speech.has(v.variant))) continue;
    for (const f of Object.values(v.files ?? {})) {
      add(f?.webm);
      add(f?.sprite);
    }
  }
  return out;
}

/** The blocks in force with their reasons, for the organisation's administrators (Manage → Organisation → Mascot). */
export async function blocksForOrganisation(tx: Tx, tenantId: string): Promise<OrganisationMascotBlock[]> {
  const rows = await tx<
    {
      part: BlockPart;
      key: string;
      facts: string;
      ground: "law" | "terms";
      rule: string;
      blockedAt: Date;
      ref: string | null;
    }[]
  >`
    select b.part, b.key, b.facts, b.ground, b.rule, b.blocked_at, s.ref
    from tenant_mascot_blocks b left join statements_of_reasons s on s.id = b.statement_id
    where b.tenant_id = ${tenantId} and b.lifted_at is null
    order by case b.part when 'set' then 0 when 'slot' then 1 else 2 end, b.key`;
  return rows.map((r) => ({
    part: r.part,
    key: r.part === "set" ? null : r.key,
    since: r.blockedAt.toISOString(),
    facts: r.facts,
    ground: r.ground,
    rule: r.rule,
    statement: r.ref ? Number(r.ref) : null,
  }));
}

// ── What a statement or a mail calls a block ──

const LABELS: Record<
  TextLocale,
  { set: (n: string) => string; slot: (n: string, k: string) => string; speech: (n: string, k: string) => string }
> = {
  en: {
    set: (n) => `Mascot “${n}”`,
    slot: (n, k) => `Mascot “${n}”, picture “${k}”`,
    speech: (n, k) => `Mascot “${n}”, speech loop “${k}”`,
  },
  de: {
    set: (n) => `Maskottchen „${n}“`,
    slot: (n, k) => `Maskottchen „${n}“, Bild „${k}“`,
    speech: (n, k) => `Maskottchen „${n}“, Sprachschleife „${k}“`,
  },
  fr: {
    set: (n) => `Mascotte « ${n} »`,
    slot: (n, k) => `Mascotte « ${n} », image « ${k} »`,
    speech: (n, k) => `Mascotte « ${n} », boucle vocale « ${k} »`,
  },
  es: {
    set: (n) => `Mascota «${n}»`,
    slot: (n, k) => `Mascota «${n}», imagen «${k}»`,
    speech: (n, k) => `Mascota «${n}», bucle de voz «${k}»`,
  },
  it: {
    set: (n) => `Mascotte «${n}»`,
    slot: (n, k) => `Mascotte «${n}», immagine «${k}»`,
    speech: (n, k) => `Mascotte «${n}», ciclo di parlato «${k}»`,
  },
  et: {
    set: (n) => `Maskott „${n}“`,
    slot: (n, k) => `Maskott „${n}“, pilt „${k}“`,
    speech: (n, k) => `Maskott „${n}“, kõnesilmus „${k}“`,
  },
};

/** What is blocked, in the reader's language: the mascot by its name, and the picture or speech loop. */
export function blockLabel(locale: Locale | null | undefined, name: string, part: BlockPart, key: string): string {
  const l = LABELS[textLocale(locale ?? "en")];
  return (part === "set" ? l.set(name) : part === "slot" ? l.slot(name, key) : l.speech(name, key)).slice(0, 300);
}

/**
 * A statement's topic for item kind "organisation_mascot" (its item is the block): in the reader's
 * language, with the mascot's name when it was blocked. Null when the block is gone.
 */
export async function statementTopic(sql: Sql, blockId: string | null, locale: Locale | null): Promise<string | null> {
  if (!blockId) return null;
  const [b] = await sql<
    { part: BlockPart; key: string; name: string }[]
  >`select part, key, name from tenant_mascot_blocks where id = ${blockId}`;
  return b ? blockLabel(locale, b.name, b.part, b.key) : null;
}
