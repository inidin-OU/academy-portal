import type { ReactNode } from "react";

/**
 * Small flags for the language trainer's languages, drawn here (no emoji: Windows shows those as
 * two letters). A language is shown by the flag of the country most linked with it; Arabic has
 * none (many countries), it shows a globe. Each also gives two colours for the soft splash behind
 * the language's card, so what belongs to one language is seen at a glance.
 */
type Flag = { draw: ReactNode; tint: [string, string] };

const H = (colours: string[], weights?: number[]): ReactNode => {
  const total = (weights ?? colours.map(() => 1)).reduce((a, b) => a + b, 0);
  let y = 0;
  return colours.map((c, i) => {
    const h = (20 * (weights?.[i] ?? 1)) / total;
    const r = <rect key={i} x="0" y={y} width="30" height={h} fill={c} />;
    y += h;
    return r;
  });
};
const V = (colours: string[]): ReactNode =>
  colours.map((c, i) => (
    <rect key={i} x={(30 / colours.length) * i} y="0" width={30 / colours.length} height="20" fill={c} />
  ));
const NORDIC = (ground: string, cross: string, inner?: string): ReactNode => (
  <>
    <rect width="30" height="20" fill={ground} />
    <rect x="8" y="0" width="5" height="20" fill={cross} />
    <rect x="0" y="7.5" width="30" height="5" fill={cross} />
    {inner && (
      <>
        <rect x="9.5" y="0" width="2" height="20" fill={inner} />
        <rect x="0" y="9" width="30" height="2" fill={inner} />
      </>
    )}
  </>
);

const FLAGS: Record<string, Flag> = {
  de: { draw: H(["#000000", "#DD0000", "#FFCE00"]), tint: ["#DD0000", "#FFCE00"] },
  fr: { draw: V(["#0055A4", "#FFFFFF", "#EF4135"]), tint: ["#0055A4", "#EF4135"] },
  it: { draw: V(["#009246", "#FFFFFF", "#CE2B37"]), tint: ["#009246", "#CE2B37"] },
  es: { draw: H(["#AA151B", "#F1BF00", "#AA151B"], [1, 2, 1]), tint: ["#AA151B", "#F1BF00"] },
  et: { draw: H(["#0072CE", "#000000", "#FFFFFF"]), tint: ["#0072CE", "#000000"] },
  pt: {
    draw: (
      <>
        <rect width="12" height="20" fill="#006600" />
        <rect x="12" width="18" height="20" fill="#FF0000" />
        <circle cx="12" cy="10" r="3.5" fill="#FFCC00" />
      </>
    ),
    tint: ["#006600", "#FF0000"],
  },
  nl: { draw: H(["#AE1C28", "#FFFFFF", "#21468B"]), tint: ["#AE1C28", "#21468B"] },
  pl: { draw: H(["#FFFFFF", "#DC143C"]), tint: ["#DC143C", "#DC143C"] },
  ro: { draw: V(["#002B7F", "#FCD116", "#CE1126"]), tint: ["#002B7F", "#FCD116"] },
  hu: { draw: H(["#CE2939", "#FFFFFF", "#477050"]), tint: ["#CE2939", "#477050"] },
  ru: { draw: H(["#FFFFFF", "#0039A6", "#D52B1E"]), tint: ["#0039A6", "#D52B1E"] },
  uk: { draw: H(["#0057B7", "#FFD700"]), tint: ["#0057B7", "#FFD700"] },
  cs: {
    draw: (
      <>
        {H(["#FFFFFF", "#D7141A"])}
        <path d="M0 0 L15 10 L0 20 Z" fill="#11457E" />
      </>
    ),
    tint: ["#11457E", "#D7141A"],
  },
  sv: { draw: NORDIC("#006AA7", "#FECC00"), tint: ["#006AA7", "#FECC00"] },
  da: { draw: NORDIC("#C8102E", "#FFFFFF"), tint: ["#C8102E", "#C8102E"] },
  no: { draw: NORDIC("#BA0C2F", "#FFFFFF", "#00205B"), tint: ["#BA0C2F", "#00205B"] },
  fi: { draw: NORDIC("#FFFFFF", "#002F6C"), tint: ["#002F6C", "#002F6C"] },
  el: {
    draw: (
      <>
        {H(["#0D5EAF", "#FFFFFF", "#0D5EAF", "#FFFFFF", "#0D5EAF", "#FFFFFF", "#0D5EAF", "#FFFFFF", "#0D5EAF"])}
        <rect width="11.1" height="11.1" fill="#0D5EAF" />
        <rect x="4.4" width="2.2" height="11.1" fill="#FFFFFF" />
        <rect y="4.4" width="11.1" height="2.2" fill="#FFFFFF" />
      </>
    ),
    tint: ["#0D5EAF", "#0D5EAF"],
  },
  tr: {
    draw: (
      <>
        <rect width="30" height="20" fill="#E30A17" />
        <circle cx="11" cy="10" r="5" fill="#FFFFFF" />
        <circle cx="12.3" cy="10" r="4" fill="#E30A17" />
        <circle cx="17.5" cy="10" r="1.6" fill="#FFFFFF" />
      </>
    ),
    tint: ["#E30A17", "#E30A17"],
  },
  en: {
    draw: (
      <>
        <rect width="30" height="20" fill="#012169" />
        <path d="M0 0 L30 20 M30 0 L0 20" stroke="#FFFFFF" strokeWidth="4" />
        <path d="M0 0 L30 20 M30 0 L0 20" stroke="#C8102E" strokeWidth="1.6" />
        <path d="M15 0 V20 M0 10 H30" stroke="#FFFFFF" strokeWidth="6" />
        <path d="M15 0 V20 M0 10 H30" stroke="#C8102E" strokeWidth="3.4" />
      </>
    ),
    tint: ["#012169", "#C8102E"],
  },
  zh: {
    draw: (
      <>
        <rect width="30" height="20" fill="#DE2910" />
        <path
          d="M6 3 L7.2 6.6 L11 6.6 L7.9 8.8 L9.1 12.4 L6 10.2 L2.9 12.4 L4.1 8.8 L1 6.6 L4.8 6.6 Z"
          fill="#FFDE00"
        />
      </>
    ),
    tint: ["#DE2910", "#FFDE00"],
  },
  ja: {
    draw: (
      <>
        <rect width="30" height="20" fill="#FFFFFF" />
        <circle cx="15" cy="10" r="6" fill="#BC002D" />
      </>
    ),
    tint: ["#BC002D", "#BC002D"],
  },
  ko: {
    draw: (
      <>
        <rect width="30" height="20" fill="#FFFFFF" />
        <path d="M9.5 10 A5.5 5.5 0 0 1 20.5 10 Z" fill="#CD2E3A" />
        <path d="M9.5 10 A5.5 5.5 0 0 0 20.5 10 Z" fill="#0047A0" />
      </>
    ),
    tint: ["#CD2E3A", "#0047A0"],
  },
};

/** A language's flag (a globe where there is none), as a small rounded picture beside its name. */
export function LanguageFlag({ code, className = "h-3.5 w-5" }: { code: string; className?: string }) {
  const flag = FLAGS[code.slice(0, 2)];
  if (!flag) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className={`${className} text-slate-500`}
        aria-hidden
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 30 20"
      className={`${className} shrink-0 overflow-hidden rounded-[3px] ring-1 ring-black/10`}
      aria-hidden
    >
      {flag.draw}
    </svg>
  );
}

/** A colour as rgba with this much opacity. */
const soft = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/** A soft splash in the language's flag colours, behind its card (none for a language without a flag). */
export function languageSplash(code: string): { backgroundImage: string } | undefined {
  const flag = FLAGS[code.slice(0, 2)];
  if (!flag) return undefined;
  const [a, b] = flag.tint;
  return {
    backgroundImage: [
      `radial-gradient(ellipse 70% 90% at 0% 0%, ${soft(a, 0.24)}, transparent 70%)`,
      `radial-gradient(ellipse 60% 80% at 100% 100%, ${soft(b, 0.2)}, transparent 70%)`,
      `radial-gradient(ellipse 40% 50% at 85% 10%, ${soft(a, 0.1)}, transparent 70%)`,
    ].join(", "),
  };
}
