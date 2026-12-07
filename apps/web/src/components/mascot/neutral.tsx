import { mascotFamily, neutralFace, STILL_SCALE, type NeutralFace } from "@/lib/mascot";

/**
 * The neutral figure (ADR 0365): what every slot shows without the operator's set, in an
 * organisation that chose it, and on the sign-in page. A plain speech bubble with a face in the
 * brand colours, no character of its own; drawn at 90 % of its square like every still.
 */
const NAVY = "#1a3865";
const TEAL = "#0e8c88";

function Face({ face, colour = "#fff" }: { face: NeutralFace; colour?: string }) {
  return (
    <g>
      <circle cx="38" cy="42" r="4.5" fill={colour} />
      <circle cx="62" cy="42" r="4.5" fill={colour} />
      {face === "open" && <path d="M37 55 Q50 72 63 55 Z" fill={colour} />}
      {face === "smile" && (
        <path d="M37 56 Q50 67 63 56" fill="none" stroke={colour} strokeWidth="5" strokeLinecap="round" />
      )}
      {face === "calm" && <path d="M39 59 H61" fill="none" stroke={colour} strokeWidth="5" strokeLinecap="round" />}
    </g>
  );
}

/** The bubble: a round head with a small tail at the lower left. */
const Bubble = ({ fill, stroke }: { fill: string; stroke?: string }) => (
  <path
    d="M50 10a36 36 0 1 1-17.8 67.3L16 86l5.4-17.2A36 36 0 0 1 50 10z"
    fill={fill}
    stroke={stroke}
    strokeWidth={stroke ? 4 : undefined}
    strokeLinejoin="round"
  />
);

function Figure({ slot, face }: { slot: string; face: NeutralFace }) {
  switch (mascotFamily(slot)) {
    case "portrait":
      return (
        <>
          <circle cx="50" cy="50" r="46" fill={TEAL} />
          <g transform="translate(0 6)">
            <Face face={face} />
          </g>
        </>
      );
    case "symbol":
      return slot === "symbol.white" ? (
        <Bubble fill="none" stroke="#fff" />
      ) : (
        <>
          <Bubble fill={TEAL} />
          <Face face="smile" colour={NAVY} />
        </>
      );
    case "pose":
      return (
        <>
          <rect x="30" y="50" width="40" height="44" rx="16" fill={NAVY} />
          <g transform="translate(20 0) scale(0.6)">
            <Bubble fill={TEAL} />
            <Face face={face} />
          </g>
        </>
      );
    default:
      return (
        <>
          <Bubble fill={TEAL} />
          <Face face={face} />
        </>
      );
  }
}

/** The neutral figure of a slot, `size` CSS pixels square; `face` overrides the slot's (the speaking mouth). */
export function NeutralMascot({
  slot,
  size,
  face,
  label,
  className = "",
}: {
  slot: string;
  size: number;
  face?: NeutralFace;
  label?: string;
  className?: string;
}) {
  const inset = ((1 - STILL_SCALE) / 2) * 100;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      focusable="false"
      data-mascot="neutral"
    >
      <g transform={`translate(${inset} ${inset}) scale(${STILL_SCALE})`}>
        <Figure slot={slot} face={face ?? neutralFace(slot)} />
      </g>
    </svg>
  );
}
