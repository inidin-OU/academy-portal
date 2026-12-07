"use client";
/**
 * The sign-in page's views and rules without state (`page.tsx` holds it): titles, where to land after signing in,
 * the company and social sign-ins, the account choice, the form, passkeys and the links between the ways.
 */
import type { Dispatch, FormEvent, ReactNode, SetStateAction } from "react";
import type { AccountChoice, AuthMethods, AuthResponse, SsoSignInOption } from "@academy/contracts";
import { Notice, OrDivider, PasswordInput, SsoButtons } from "@/components/auth-card";
import { Button, buttonClass, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import type { useI18n } from "@/lib/i18n";

/** The way of signing in the page shows. */
export type Mode = "password" | "link" | "forgot" | "company";
type T = ReturnType<typeof useI18n>["t"];

/** Where to go after signing in: a same-site path from ?next= (e.g. back to a course in the catalog), else home. */
export function nextPath(): string {
  if (typeof window === "undefined") return "/home";
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/home";
}

/**
 * Where a fresh sign-in lands: a password from before the current rules, or an administrator without two-step
 * sign-in, sets that up first; one learning on their own goes to their learning, else ?next= or home.
 */
export function landingPath(s: AuthResponse): string {
  return s.passwordOutdated
    ? "/account?password=outdated#security"
    : s.twoFactorRequired
      ? "/account?twofactor=required#security"
      : (s.kind === "account" || s.kind === "learner") && nextPath() === "/home"
        ? "/learning"
        : nextPath();
}

/** The card's title for the way shown. */
export function titleOf(t: T, mode: Mode): string {
  return mode === "forgot"
    ? t("auth.forgot.title")
    : mode === "link"
      ? t("auth.login.linkTitle")
      : mode === "company"
        ? t("auth.company.title")
        : t("auth.login.title");
}

/** The card's subtitle for the way shown; an organisation's own sign-in link names it. */
export function subtitleOf(t: T, mode: Mode, org: { name: string } | null): string {
  return mode === "forgot"
    ? t("auth.forgot.subtitle")
    : mode === "link"
      ? t("auth.login.linkSubtitle")
      : mode === "company"
        ? t("auth.company.subtitle")
        : org
          ? t("auth.login.orgSubtitle", { organisation: org.name })
          : t("auth.login.subtitle");
}

/** The ways the server offers when it cannot be asked: everything but the optional ones. */
export const FALLBACK_METHODS: AuthMethods = {
  password: true,
  magicLink: true,
  passkeys: true,
  signup: true,
  studentSignup: false,
  companySignIn: false,
  oauth: [],
  devLogin: false,
};

/** The page's state and actions the views read. */
export type LoginView = {
  t: T;
  mode: Mode;
  setMode: (mode: Mode) => void;
  setError: (error: string | null) => void;
  methods: AuthMethods | null;
  companyOptions: SsoSignInOption[];
  choices: AccountChoice[] | null;
  sentTo: string | null;
  setSentTo: (to: string | null) => void;
  busy: boolean;
  error: string | null;
  email: string;
  setEmail: Dispatch<SetStateAction<string>>;
  password: string;
  setPassword: Dispatch<SetStateAction<string>>;
  signInTo: (to: { tenantSlug?: string; platform?: boolean }) => Promise<void>;
  submit: { password: (e: FormEvent) => void; link: (e: FormEvent) => void; company: (e: FormEvent) => void };
  passkeys: boolean;
  passkeyMissed: boolean;
  passkeySignIn: () => Promise<void>;
};

/** The organisation's company sign-ins (?org=); shown only with the password way. */
export function companyOptionsElement(v: LoginView): ReactNode {
  const { t } = v;
  return (
    v.mode === "password" &&
    v.companyOptions.length > 0 && (
      <>
        <div className="space-y-2" data-testid="company-options">
          {v.companyOptions.map((o) => (
            <a key={o.id} href={o.startUrl} className={buttonClass("primary", "w-full")}>
              {t("auth.continueWith", { provider: o.name })}
            </a>
          ))}
        </div>
        <OrDivider />
      </>
    )
  );
}

/** Google, Microsoft or GitHub, where the server offers them; shown only with the password way. */
export function socialElement(v: LoginView): ReactNode {
  const { methods } = v;
  return (
    v.mode === "password" &&
    methods &&
    methods.oauth.length > 0 && (
      <>
        <SsoButtons providers={methods.oauth} href={(p) => api.oauthStartUrl(p)} />
        <OrDivider />
      </>
    )
  );
}

/** The accounts one email and password opened, one button each. */
export function choicesElement(v: LoginView): ReactNode {
  const { t, choices } = v;
  return (
    choices &&
    v.mode === "password" &&
    !v.sentTo && (
      <div className="space-y-2" data-testid="account-choices">
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("auth.login.chooseAccount")}</p>
        {choices.map((c) => (
          <Button
            key={c.organisation?.slug ?? "platform"}
            variant="secondary"
            className="w-full"
            disabled={v.busy}
            onClick={() => void v.signInTo(c.organisation ? { tenantSlug: c.organisation.slug } : { platform: true })}
          >
            {c.organisation?.name ?? t("auth.login.platformAccount")}
          </Button>
        ))}
      </div>
    )
  );
}

/** The submit button's text for the way shown, or that it is working. */
function submitLabel(t: T, busy: boolean, mode: Mode): string {
  return busy
    ? t("auth.login.submitting")
    : mode === "password"
      ? t("auth.login.submit")
      : mode === "forgot"
        ? t("auth.forgot.submit")
        : mode === "company"
          ? t("auth.company.submit")
          : t("auth.login.linkSubmit");
}

/** The form for the way shown, or after a link was sent the note with the way back. */
export function formElement(v: LoginView): ReactNode {
  const { t, mode, sentTo } = v;
  return sentTo ? (
    <div className="space-y-4">
      <Notice>
        {mode === "forgot" ? t("auth.forgot.sent", { email: sentTo }) : t("auth.login.linkSent", { email: sentTo })}
      </Notice>
      <Button variant="ghost" className="w-full" onClick={() => (v.setSentTo(null), v.setMode("password"))}>
        {t("auth.forgot.back")}
      </Button>
    </div>
  ) : (
    <form
      onSubmit={mode === "password" ? v.submit.password : mode === "company" ? v.submit.company : v.submit.link}
      className="space-y-4"
    >
      <Field label={t("auth.email")}>
        <Input
          required
          type="email"
          value={v.email}
          onChange={(e) => v.setEmail(e.target.value)}
          placeholder={t("auth.emailPlaceholder")}
          autoComplete="email"
          autoFocus
        />
      </Field>
      {mode === "password" && (
        <Field label={t("auth.password")}>
          <PasswordInput
            required
            value={v.password}
            onChange={(e) => v.setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </Field>
      )}
      <ErrorText error={v.error} />
      <Button type="submit" disabled={v.busy} className="w-full">
        {submitLabel(t, v.busy, mode)}
      </Button>
    </form>
  );
}

/** Signing in with a passkey, and the note when the window closed without one. */
export function passkeyElement(v: LoginView): ReactNode {
  const { t } = v;
  return (
    v.mode === "password" &&
    v.passkeys &&
    v.methods?.passkeys !== false &&
    !v.sentTo && (
      <>
        <Button
          variant="secondary"
          className="w-full"
          disabled={v.busy}
          onClick={() => void v.passkeySignIn()}
          data-testid="passkey-sign-in"
        >
          <span aria-hidden>🔑</span>
          {t("auth.passkey.signIn")}
        </Button>
        {v.passkeyMissed && (
          <Notice tone="slate">
            <span data-testid="passkey-other-device">
              {t("auth.passkey.notHere")} {t("auth.passkey.notHereLogin")}
            </span>
          </Notice>
        )}
      </>
    )
  );
}

/** The way to the company sign-in, where the server offers it. */
export function companyButtonElement(v: LoginView): ReactNode {
  return (
    v.mode === "password" &&
    v.methods?.companySignIn &&
    !v.sentTo && (
      <Button
        variant="secondary"
        className="w-full"
        disabled={v.busy}
        onClick={() => (v.setMode("company"), v.setError(null))}
        data-testid="company-sign-in"
      >
        <span aria-hidden>🏢</span>
        {v.t("auth.company.button")}
      </Button>
    )
  );
}

/** The links between the ways: to the link or the forgotten password, or back to the password. */
export function switchElement(v: LoginView): ReactNode {
  const { t, mode } = v;
  return (
    !v.sentTo && (
      <div className="flex flex-col items-center gap-2 text-sm">
        {mode === "password" ? (
          <>
            {v.methods?.magicLink !== false && (
              <button
                type="button"
                className="text-brand-600 hover:underline"
                onClick={() => (v.setMode("link"), v.setError(null))}
              >
                {t("auth.login.useLink")}
              </button>
            )}
            <button
              type="button"
              className="text-slate-500 hover:underline"
              onClick={() => (v.setMode("forgot"), v.setError(null))}
            >
              {t("auth.login.forgot")}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="text-brand-600 hover:underline"
            onClick={() => (v.setMode("password"), v.setError(null))}
          >
            {mode === "forgot" ? t("auth.forgot.back") : t("auth.login.usePassword")}
          </button>
        )}
      </div>
    )
  );
}
