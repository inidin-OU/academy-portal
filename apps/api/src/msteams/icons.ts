// The Teams app's icons: from the operator's mascot or generated, in the colours and sizes Teams asks for.
import type Sharp from "sharp";
import type { Sql } from "../db/client.js";
import { mascotSettings, setFile, stillFiles, type MascotRow } from "../mascot/mascot.js";
import { png } from "./package.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * The Teams app's two icons from the operator's mascot (ADR 0373): the colour icon (192 × 192) from
 * `symbol.colour`, the outline icon (32 × 32, white on transparent, as Teams requires) from
 * `symbol.white`. The Teams app is the platform's, so only the operator's set counts, never an
 * organisation's own; an organisation that chose the neutral figure keeps the generated icons, and so
 * does every installation without a set or without both symbols.
 */

export interface TeamsIcons {
  color: Buffer;
  outline: Buffer;
}

/** What the icons come from, kept with each downloaded package (teams_apps.package_icons). */
export type IconSource = "generated" | `mascot:${string}`;

async function operatorSymbols(sql: Sql, tenantId: string): Promise<MascotRow | null> {
  const [t] = await sql<{ mascot: string }[]>`select mascot from tenants where id = ${tenantId}`;
  if (t?.mascot === "neutral") return null;
  const row = await mascotSettings(sql);
  if (!row) return null;
  const has = (slot: string) => Object.keys(stillFiles(row, slot, "webp")).length > 0;
  return has("symbol.colour") && has("symbol.white") ? row : null;
}

/** Where this organisation's icons come from now, without making them. */
export async function teamsIconSource(sql: Sql, tenantId: string): Promise<IconSource> {
  const row = await operatorSymbols(sql, tenantId).catch(
    warnIgnored("msteams.icons", "the operator's symbols couldn't be read: the default icons hold", null),
  );
  return row ? `mascot:${row.version}` : "generated";
}

/** The file of a symbol at the smallest size not below `edge`, else its largest. */
function pick(row: MascotRow, slot: string, edge: number): string | undefined {
  const sizes = Object.entries(stillFiles(row, slot, "webp"))
    .map(([s, n]) => [Number(s), n] as const)
    .sort((a, b) => a[0] - b[0]);
  return (sizes.find(([s]) => s >= edge) ?? sizes.at(-1))?.[1];
}

let sharp: typeof Sharp | null = null;
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/** A square of `edge` pixels, RGBA, from a stored picture; the figure kept whole on transparent. */
async function square(bytes: Buffer, edge: number): Promise<Buffer> {
  sharp ??= (await import("sharp")).default;
  return sharp(bytes, { limitInputPixels: 2048 * 2048, failOn: "error", animated: false })
    .resize(edge, edge, { fit: "contain", background: TRANSPARENT })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

/** An RGBA buffer as a PNG. */
const encode = (rgba: Buffer, edge: number) =>
  png(edge, edge, (x, y) => {
    const at = (y * edge + x) * 4;
    return [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!, rgba[at + 3]!];
  });

/** Every pixel white, its coverage kept; faint haze left out, so the outline stays clean. */
export function whiteOnTransparent(rgba: Buffer): Buffer {
  const out = Buffer.alloc(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]! < 16 ? 0 : rgba[i + 3]!;
    out[i] = out[i + 1] = out[i + 2] = alpha ? 255 : 0;
    out[i + 3] = alpha;
  }
  return out;
}

/** The two icons from the operator's set; null for the generated ones. Never fails the download. */
export async function teamsIcons(
  sql: Sql,
  tenantId: string,
): Promise<{ icons: TeamsIcons | null; source: IconSource }> {
  try {
    const row = await operatorSymbols(sql, tenantId);
    if (!row) return { icons: null, source: "generated" };
    const set = { owner: "operator" as const, row };
    const colour = await setFile(sql, set, pick(row, "symbol.colour", 192));
    const white = await setFile(sql, set, pick(row, "symbol.white", 32));
    if (!colour || !white || colour.type !== "image/webp" || white.type !== "image/webp")
      return { icons: null, source: "generated" };
    return {
      icons: {
        color: encode(await square(colour.bytes, 192), 192),
        outline: encode(whiteOnTransparent(await square(white.bytes, 32)), 32),
      },
      source: `mascot:${row.version}`,
    };
  } catch {
    return { icons: null, source: "generated" };
  }
}
