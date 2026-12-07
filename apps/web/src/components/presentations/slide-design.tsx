import { createContext, useContext, useMemo, type CSSProperties, type ReactNode } from "react";
import type { CanvasDeck, DeckFrame, DeckItem, DesignShape, SlideDesign } from "@academy/contracts";
import { useOperator } from "@/lib/portal";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** What slides need to draw their design: the deck's design, each slide's number and the presentation's title. */
interface DesignInfo {
  design?: SlideDesign;
  numbers: Map<string, number>;
  title: string;
}
const DesignContext = createContext<DesignInfo>({ numbers: new Map(), title: "" });

/** Gives the slides of a deck what they need to draw its design. */
export function DeckDesign({ deck, children }: { deck: CanvasDeck; children: ReactNode }) {
  const value = useMemo(() => {
    const numbers = new Map<string, number>();
    deck.path.forEach((id, n) => numbers.has(id) || numbers.set(id, n + 1));
    // The presentation's title is its first slide's title.
    const first = deck.items.find((i) => i.id === deck.path[0]);
    return { design: deck.design, numbers, title: first?.type === "frame" ? first.title : "" };
  }, [deck.design, deck.path, deck.items]);
  return <DesignContext.Provider value={value}>{children}</DesignContext.Provider>;
}

/** The design's ground of a slide with a role, or undefined (the slide's own colour applies). */
export function useSlideGround(item: DeckItem): string | undefined {
  const { design } = useContext(DesignContext);
  return design && item.type === "frame" && item.role ? design[item.role].fill : undefined;
}

const pct = (n: number) => `${n * 100}%`;
/** Where a design's logo is: the operator's ("academy", ADR 0269) or an organisation's own, both at the API. */
const logoSrc = (logo: string, academy: string | null) =>
  logo === "academy" ? (academy ? apiUrl(academy) : undefined) : apiUrl(logo);

/** A design's footer with the operator's {product} and {website} filled in; a part left empty drops its separator. */
const footerText = (footer: string, operator: { product: string; websiteLabel: string | null }) =>
  footer
    .replace(/\{product\}/g, operator.product)
    .replace(/\{website\}/g, operator.websiteLabel ?? "")
    .replace(/(\s*·\s*)+$/, "")
    .replace(/^(\s*·\s*)+/, "");

/** What the design draws behind a slide's own content: bands, shapes, the logo, footer lines. */
export function SlideBackdrop({ frame }: { frame: DeckFrame }) {
  const { design, numbers, title } = useContext(DesignContext);
  const operator = useOperator();
  if (!design || !frame.role) return null;
  const logo = design.logo ? logoSrc(design.logo, operator.logo?.url ?? null) : undefined;
  return (
    <>
      {design[frame.role].shapes.map((s, n) => (
        <Shape
          key={n}
          shape={s}
          frame={frame}
          logo={logo}
          logoAlt={design.logo === "academy" ? (operator.logo?.alt ?? "") : ""}
          text={
            s.type === "text"
              ? s.text === "footer"
                ? footerText(design.footer, operator)
                : s.text === "deck"
                  ? title
                  : String(numbers.get(frame.id) ?? "")
              : ""
          }
        />
      ))}
    </>
  );
}

function Shape({
  shape: s,
  frame,
  logo,
  logoAlt = "",
  text,
}: {
  shape: DesignShape;
  frame: DeckFrame;
  logo?: string;
  logoAlt?: string;
  text: string;
}) {
  const box: CSSProperties = { position: "absolute", left: pct(s.x), top: pct(s.y), width: pct(s.w), height: pct(s.h) };
  switch (s.type) {
    case "rect":
      return <div aria-hidden style={{ ...box, background: s.fill, borderRadius: s.corners?.map(pct).join(" ") }} />;
    case "ellipse":
      return (
        <div
          aria-hidden
          style={{
            ...box,
            borderRadius: "50%",
            boxSizing: "border-box",
            background: s.fill ?? "transparent",
            border: s.stroke ? `${s.line * frame.h}px solid ${s.stroke}` : undefined,
          }}
        />
      );
    case "logo":
      if (!logo) return null;
      return (
        <div
          style={{
            ...box,
            display: "flex",
            justifyContent: s.align === "left" ? "flex-start" : s.align === "right" ? "flex-end" : "center",
            ...(s.plate
              ? {
                  background: s.plate,
                  borderRadius: frame.h * 0.016,
                  padding: frame.h * 0.016,
                  boxSizing: "border-box",
                }
              : {}),
          }}
        >
          <img src={logo} alt={logoAlt} draggable={false} className="h-full w-auto max-w-full object-contain" />
        </div>
      );
    case "text":
      return (
        <div
          aria-hidden
          className="truncate"
          style={{
            ...box,
            display: "flex",
            alignItems: "center",
            justifyContent: s.align === "left" ? "flex-start" : s.align === "right" ? "flex-end" : "center",
            fontSize: s.size * frame.h,
            lineHeight: 1.2,
            color: s.color,
            fontWeight: s.bold ? 700 : 400,
          }}
        >
          {text}
        </div>
      );
  }
}

/**
 * The marks of slides made or changed by AI, on top of everything on them, in the viewer's language.
 * They cannot be taken off: the editor offers no way, and the server keeps them.
 */
export function AiMarks({ deck }: { deck: CanvasDeck }) {
  const { t } = useI18n();
  return (
    <>
      {deck.items.map((f) =>
        f.type === "frame" && f.ai ? (
          <div
            key={`ai-${f.id}`}
            className="pointer-events-none absolute"
            style={{
              left: f.x,
              top: f.y,
              width: f.w,
              height: f.h,
              transform: f.rotation ? `rotate(${f.rotation}deg)` : undefined,
            }}
          >
            <span
              className="absolute flex items-center rounded-full border border-slate-300 bg-white/95 font-semibold whitespace-nowrap text-slate-700"
              style={{
                right: f.w * 0.022,
                top: f.h * 0.035,
                gap: f.h * 0.01,
                padding: `${f.h * 0.01}px ${f.h * 0.018}px`,
                fontSize: f.h * 0.02,
              }}
            >
              <svg
                width={f.h * 0.026}
                height={f.h * 0.026}
                viewBox="0 0 24 24"
                fill="none"
                stroke="#0e8c88"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
                <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
              </svg>
              {t(f.ai === "made" ? "studio.presentations.ai.made" : "studio.presentations.ai.edited")}
            </span>
          </div>
        ) : null,
      )}
    </>
  );
}
