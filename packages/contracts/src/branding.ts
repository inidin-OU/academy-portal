import type { OperatorView } from "./platform-operator";
import { z } from "zod";

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hexOf = (c: Rgb) =>
  "#" +
  c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
function luminance(hex: string): number {
  const c = rgbOf(hex)
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
/** The WCAG contrast ratio of two colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
export const contrastOnWhite = (hex: string) => contrast(hex, "#ffffff");
/** `share` of `hex` mixed into `base`, like CSS color-mix in sRGB. */
export const mix = (hex: string, base: string, share: number) => {
  const a = rgbOf(hex),
    b = rgbOf(base);
  return hexOf([0, 1, 2].map((i) => a[i]! * share + b[i]! * (1 - share)) as Rgb);
};
/** Text on a coloured surface: white or the portal's dark ink, whichever reads better. */
export const INK = "#0f172a";
export const inkOn = (bg: string) => (contrast(bg, "#ffffff") >= contrast(bg, INK) ? "#ffffff" : INK);
/** `hex`, darkened step by step until it reaches `ratio` against white. */
function darkenTo(hex: string, ratio: number): string {
  let c = hex;
  for (let i = 0; contrastOnWhite(c) < ratio && i < 40; i++) c = mix(c, "#000000", 0.95);
  return c;
}
const Hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((v) => v.toLowerCase());
export const BrandColor = Hex.refine(
  (v) => contrastOnWhite(v) >= 4.5,
  "choose a colour with at least 4.5:1 contrast against white",
);
/** A surface (menu, header): some text colour must reach 4.5:1 on it. */
export const SurfaceColor = Hex.refine(
  (v) => contrast(v, inkOn(v)) >= 4.5,
  "choose a lighter or darker colour: text must reach 4.5:1 on it",
);
/**
 * The organisation's look in its portal (ADR 0403). Primary: buttons, links, headings. Accent: progress,
 * highlights and friendly marks (the platform's turquoise). Menu and header: the backgrounds of the menu
 * column and the top bar. Each optional colour left empty keeps the platform's own.
 * Optional colours not sent keep their saved value (older clients send only the primary colour).
 */
export const SaveBranding = z.object({
  enabled: z.boolean(),
  title: z.string().trim().min(1).max(80),
  primaryColor: BrandColor,
  accentColor: Hex.nullable().optional(),
  navColor: SurfaceColor.nullable().optional(),
  headerColor: SurfaceColor.nullable().optional(),
  welcome: z.string().trim().max(500),
  emailFooter: z.string().trim().max(500),
});
export type SaveBranding = z.infer<typeof SaveBranding>;
/** `logoUrl`: the logo the portal shows (its own portal logo, else the public page's); `portalLogoUrl`: the own portal logo only. */
export interface PortalBrand extends Omit<SaveBranding, "accentColor" | "navColor" | "headerColor"> {
  tenantId: string;
  slug: string;
  logoUrl: string | null;
  portalLogoUrl: string | null;
  published: boolean;
  accentColor: string | null;
  navColor: string | null;
  headerColor: string | null;
}
type Palette = Pick<PortalBrand, "enabled" | "primaryColor" | "accentColor" | "navColor" | "headerColor">;
/**
 * The CSS variables an organisation's look sets (ADR 0403): the brand scale from the primary colour, the
 * turquoise scale from the accent, and the menu and header surfaces with text that reads on them.
 * Derived text shades are darkened until they reach 4.5:1 against white. Nothing when the look is off.
 */
export function brandPalette(b: Palette | null): Record<string, string> {
  if (!b?.enabled) return {};
  const p = b.primaryColor,
    vars: Record<string, string> = {
      "--color-brand-50": mix(p, "#ffffff", 0.07),
      "--color-brand-100": mix(p, "#ffffff", 0.15),
      "--color-brand-200": mix(p, "#ffffff", 0.3),
      // The lighter end of buttons carries white text, so it stays at 4.5:1.
      "--color-brand-500": contrastOnWhite(mix(p, "#ffffff", 0.85)) >= 4.5 ? mix(p, "#ffffff", 0.85) : p,
      "--color-brand-600": p,
      "--color-brand-700": mix(p, "#000000", 0.8),
    };
  if (b.accentColor) {
    const a = b.accentColor;
    Object.assign(vars, {
      "--color-teal-50": mix(a, "#ffffff", 0.1),
      "--color-teal-100": mix(a, "#ffffff", 0.22),
      "--color-teal-300": mix(a, "#ffffff", 0.6),
      "--color-teal-400": mix(a, "#ffffff", 0.8),
      "--color-teal-500": a,
      "--color-teal-600": darkenTo(mix(a, "#000000", 0.8), 3),
      "--color-teal-700": darkenTo(mix(a, "#000000", 0.62), 4.5),
      "--color-teal-800": darkenTo(mix(a, "#000000", 0.48), 7),
      "--color-teal-900": darkenTo(mix(a, "#000000", 0.36), 9),
      "--color-teal-950": mix(a, "#000000", 0.22),
    });
  }
  for (const [part, bg] of [
    ["nav", b.navColor],
    ["head", b.headerColor],
  ] as const) {
    if (!bg) continue;
    const fg = inkOn(bg),
      soft = mix(fg, bg, 0.82);
    // Highlights tint the surface towards its text, never so far that the text stops reading on them.
    // A surface right at the limit has no room for that: its highlights go the other way, darker under
    // white text and lighter under dark text, where the text reads better still.
    const away = fg === "#ffffff" ? "#000000" : "#ffffff";
    const tint = (share: number) => {
      let s = share;
      while (s > 0.02 && contrast(fg, mix(fg, bg, s)) < 4.5) s -= 0.02;
      const toward = mix(fg, bg, s);
      return contrast(fg, toward) >= 4.5 ? toward : mix(away, bg, share);
    };
    const on = tint(0.16),
      hover = tint(0.1);
    Object.assign(vars, {
      [`--${part}-bg`]: bg,
      [`--${part}-fg`]: fg,
      [`--${part}-muted`]: contrast(soft, bg) >= 4.5 ? soft : fg,
      [`--${part}-label`]: contrast(mix(fg, bg, 0.68), bg) >= 3 ? mix(fg, bg, 0.68) : fg,
      [`--${part}-hover`]: hover,
      [`--${part}-on`]: on,
      [`--${part}-border`]: mix(fg, bg, 0.2),
      // Separator lines between the menu's groups, in the surface's own colour.
      [`--${part}-line`]: mix(fg, bg, 0.1),
      // The active entry's text: the primary colour where it reads on the surface, else the surface's text.
      [`--${part}-strong`]: Math.min(contrast(p, bg), contrast(p, on), contrast(p, hover)) >= 4.5 ? p : fg,
    });
  }
  return vars;
}
export const PortalHostname = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/)
  .refine((v) => !/(^|\.)(localhost|local|internal|invalid|test|example|onion)$/.test(v), "use a public DNS hostname");
export const SavePortalDomain = z.object({ hostname: PortalHostname });
export interface PortalDomain {
  hostname: string;
  status: "pending" | "verified" | "ready" | "error" | "paused";
  requested: boolean;
  verifiedAt: string | null;
  checkedAt: string | null;
  validUntil: string | null;
  error: string | null;
  txtName: string;
  txtValue: string;
  target: string;
}
export interface BrandingView {
  branding: PortalBrand;
  domain: PortalDomain | null;
}
/** `contentUrl`: the content host (SCORM packages, the lab's web preview), when one is set up. */
/** `operator`: who runs this Academy (ADR 0269). */
export interface PortalContext {
  apiUrl: string;
  webUrl: string;
  contentUrl: string | null;
  custom: boolean;
  branding: PortalBrand | null;
  operator: OperatorView;
  /** Our own servers the browser connects to (API cells, media server, relay nodes): the web app's connect-src (ADR 0334). */
  connectUrls?: string[];
}
export const PortalHandoff = z.object({ hostname: PortalHostname, challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export const RedeemPortalHandoff = z.object({
  ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
