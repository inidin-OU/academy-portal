/** A numbered part of a long settings window: "1 System and access", "2 Fields", … */
export function FormStep({ n, title }: { n: number; title: string }) {
  return (
    <h3 className="flex items-center gap-2 border-t border-slate-200 pt-3 text-sm font-semibold first:border-t-0 first:pt-0 dark:border-slate-800">
      <span
        aria-hidden
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white"
      >
        {n}
      </span>
      <span>
        <span className="sr-only">{n}. </span>
        {title}
      </span>
    </h3>
  );
}
