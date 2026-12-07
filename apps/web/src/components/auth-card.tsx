"use client";

import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import {
  PASSWORD_MIN_LENGTH,
  passwordRules,
  unmetPasswordRules,
  type AuthMethods,
  type OAuthProvider,
} from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { LanguagePicker } from "./language-picker";
import { BrandLogo, SiteFooter } from "./brand";
import { asControl, buttonClass, Input } from "./ui";

export function AuthCard({
  title,
  subtitle,
  children,
  footer,
  badge,
  figure,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  badge?: ReactNode;
  figure?: ReactNode;
}) {
  return (
    <main className="hero-glow flex min-h-dvh flex-col px-4 pt-6">
      <div className="flex justify-end">
        <LanguagePicker compact />
      </div>
      <div className="flex flex-1 items-center justify-center py-6">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center">
            <div className="flex items-center justify-center gap-3">
              <BrandLogo size={52} />
              {figure}
              {badge && (
                <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-teal-800 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-200">
                  {badge}
                </span>
              )}
            </div>
            <h1 className="mt-6 text-2xl font-bold tracking-tight text-brand-600">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-md dark:border-slate-800 dark:bg-slate-900">
            {children}
          </div>
          {footer && <div className="text-center text-sm text-slate-500">{footer}</div>}
        </div>
      </div>
      <SiteFooter className="-mx-4" />
    </main>
  );
}

/** Password field with a show/hide toggle (fewer typos than typing blind). */
export const PasswordInput = asControl(function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? "text" : "password"} className="pr-20" />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
        aria-pressed={visible}
      >
        {visible ? t("auth.hidePassword") : t("auth.showPassword")}
      </button>
    </div>
  );
});

/** What a new password still needs, ticked off while typing. */
export function PasswordRules({ password }: { password: string }) {
  const { t } = useI18n();
  const unmet = new Set(unmetPasswordRules(password));
  return (
    <ul className="grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2" data-testid="password-rules">
      {passwordRules.map((r) => (
        <li key={r} className={unmet.has(r) ? "text-slate-500" : "text-teal-700 dark:text-emerald-300"}>
          <span aria-hidden className="inline-block w-4">
            {unmet.has(r) ? "○" : "✓"}
          </span>
          {t(`auth.rules.${r}`, { count: PASSWORD_MIN_LENGTH })}
          <span className="sr-only">
            {unmet.has(r) ? ` (${t("auth.rules.missing")})` : ` (${t("auth.rules.met")})`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A field for choosing a password, with the rules it must meet below it. */
export const NewPasswordInput = asControl(function NewPasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1.5">
      <PasswordInput minLength={PASSWORD_MIN_LENGTH} maxLength={200} autoComplete="new-password" {...props} />
      <PasswordRules password={String(props.value ?? "")} />
    </div>
  );
});

/** Whether a new password meets every rule (forms keep their button off until it does). */
export const passwordAcceptable = (password: string) => unmetPasswordRules(password).length === 0;

const icons: Record<OAuthProvider, ReactNode> = {
  google: (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  ),
  microsoft: (
    <svg viewBox="0 0 21 21" className="size-5" aria-hidden>
      <path fill="#f25022" d="M1 1h9v9H1z" />
      <path fill="#00a4ef" d="M1 11h9v9H1z" />
      <path fill="#7fba00" d="M11 1h9v9h-9z" />
      <path fill="#ffb900" d="M11 11h9v9h-9z" />
    </svg>
  ),
  github: (
    <svg viewBox="0 0 16 16" className="size-5 fill-current" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  ),
};

export function ProviderIcon({ provider }: { provider: OAuthProvider }) {
  return <>{icons[provider]}</>;
}

/** "Continue with Google / Microsoft / GitHub": full-page navigations to the provider. */
export function SsoButtons({ providers, href }: { providers: OAuthProvider[]; href: (p: OAuthProvider) => string }) {
  const { t } = useI18n();
  if (!providers.length) return null;
  return (
    <div className="space-y-2">
      {providers.map((p) => (
        <a key={p} href={href(p)} className={buttonClass("secondary", "w-full")} data-provider={p}>
          <ProviderIcon provider={p} />
          {t("auth.continueWith", { provider: t(`auth.providers.${p}`) })}
        </a>
      ))}
    </div>
  );
}

export function OrDivider() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-slate-400">
      <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
      {t("auth.orDivider")}
      <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

/**
 * The public handbook's page on signing in and signing up (help audit H14): reachable before anyone is
 * signed in. `part`: a section of it.
 */
export function SignInHelp({ methods, part }: { methods: Pick<AuthMethods, "signInHelp"> | null; part?: string }) {
  const { t } = useI18n();
  const href = methods?.signInHelp;
  if (!href) return null;
  return (
    <p className="text-center text-sm">
      <a
        href={part ? `${href}#${part}` : href}
        target="_blank"
        rel="noopener"
        className="text-slate-500 hover:underline"
      >
        {t("auth.login.signInHelp")} ↗
      </a>
    </p>
  );
}

export function Notice({ children, tone = "green" }: { children: ReactNode; tone?: "green" | "slate" }) {
  return (
    <p
      role="status"
      className={
        tone === "green"
          ? "rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-700 dark:bg-emerald-950 dark:text-emerald-300"
          : "rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-300"
      }
    >
      {children}
    </p>
  );
}
