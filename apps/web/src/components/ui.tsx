import {
  cloneElement,
  isValidElement,
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Rich } from "@/components/rich-line";
import { MoreText } from "@/components/more-text";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost";

/** Button styling, also usable on links that should look like buttons. */
export function buttonClass(variant: Variant = "primary", className?: string) {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50",
    variant === "primary" &&
      "bg-linear-to-br from-brand-600 to-brand-500 text-white shadow-sm shadow-brand-600/25 hover:from-brand-700 hover:to-brand-600",
    variant === "secondary" &&
      "border border-slate-200 bg-white text-brand-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800",
    variant === "ghost" && "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
    className,
  );
}

export function Button({
  variant,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button {...props} className={buttonClass(variant, className)} />;
}

const fieldClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-100 dark:border-slate-700 dark:bg-slate-900 dark:focus:ring-brand-700";

/** Components that render a single form control and pass `id`/`aria-describedby` through to it. */
const controls = new WeakSet<object>();
export const asControl = <T extends object>(component: T): T => (controls.add(component), component);

/**
 * A labelled form field. For a single control, the label names just that control and the hint is
 * linked as its description (screen readers read "Password, edit text, At least 10 characters…").
 * Anything else (a control with a button beside it) is wrapped in the label as before.
 */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const labelText = <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>;
  const hintText = hint && (
    <span id={hintId} className="block text-xs text-slate-500">
      <Rich text={hint} />
    </span>
  );
  if (
    isValidElement(children) &&
    (typeof children.type === "string"
      ? ["input", "select", "textarea"].includes(children.type)
      : controls.has(children.type as object))
  ) {
    const el = children as ReactElement<{ id?: string; "aria-describedby"?: string }>;
    const controlId = el.props.id ?? id;
    return (
      <div className="block space-y-1.5">
        <label htmlFor={controlId} className="block">
          {labelText}
        </label>
        {cloneElement(el, { id: controlId, "aria-describedby": hint ? hintId : el.props["aria-describedby"] })}
        {hintText}
      </div>
    );
  }
  return (
    <label className="block space-y-1.5">
      {labelText}
      {children}
      {hintText}
    </label>
  );
}

export const Input = asControl((props: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...props} className={cx(fieldClass, props.className)} />
));
export const Textarea = asControl((props: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...props} className={cx(fieldClass, props.className)} />
));
export const Select = asControl((props: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...props} className={cx(fieldClass, props.className)} />
));

/**
 * A page's title: where it sits (a small coloured line above), the title, a short accent bar in the
 * board's colours and what the page is for: its first sentence, the rest behind "More". The
 * page's own buttons (add, export) sit on the right (`children` or `actions`).
 */
export function PageHeading({
  eyebrow,
  title,
  intro,
  note,
  actions,
  children,
}: {
  eyebrow?: string;
  title: string;
  intro?: string;
  note?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-xs font-semibold tracking-wide text-teal-600 uppercase dark:text-teal-500">{eyebrow}</p>
        )}
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl dark:text-white">{title}</h1>
        <span
          className="mt-2.5 block h-1 w-12 rounded-full bg-linear-to-r from-teal-500 via-sky-400 to-amber-400"
          aria-hidden
        />
        {intro && <MoreText text={intro} className="mt-3 max-w-3xl text-sm text-slate-500" />}
        {note}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {children}
    </div>
  );
}

export function Card({
  children,
  className,
  ...rest
}: { children: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  return (
    <div
      {...rest}
      className={cx(
        "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = "slate",
}: {
  children: ReactNode;
  tone?: "slate" | "green" | "amber" | "brand" | "success" | "red" | "blue";
}) {
  const tones = {
    slate: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    green: "bg-teal-50 text-teal-700 dark:bg-emerald-950 dark:text-emerald-300",
    amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    brand: "bg-brand-50 text-brand-600 dark:bg-brand-700/30 dark:text-brand-100",
    // States that must read at a glance (done, failed, left out), apart from the brand's colours.
    success: "bg-green-100 text-green-800 dark:bg-green-900/60 dark:text-green-200",
    red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
    blue: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  };
  return (
    <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone])}>
      {children}
    </span>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
      {error}
    </p>
  );
}

export const formatDuration = (s: number) => (s >= 60 ? `${Math.round(s / 60)} min` : `${s}s`);
