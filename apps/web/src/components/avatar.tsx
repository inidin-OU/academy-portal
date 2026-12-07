import { apiUrl } from "@/lib/api";
import { ProxiedImage } from "./signed-in-media";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

const sizes = { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-20 text-2xl", xl: "size-32 text-4xl" } as const;

/**
 * A person's photo, or their initials when they have none (or while it loads). `url` is relative to
 * the API. Photos need signing in (ADR 0337): fetched with the session, shown from a `blob:` address.
 */
export function Avatar({
  name,
  url,
  size = "md",
  className = "",
}: {
  name: string;
  url?: string | null;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const box = `${sizes[size]} shrink-0 rounded-full ${className}`;
  const letters = (
    <span
      aria-hidden
      className={`${box} grid place-items-center bg-teal-100 font-bold text-teal-700 dark:bg-brand-700/30 dark:text-brand-100`}
    >
      {initials(name) || "?"}
    </span>
  );
  if (url) return <ProxiedImage src={apiUrl(url)} className={`${box} object-cover`} fallback={letters} lazy />;
  return letters;
}
