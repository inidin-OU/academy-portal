"use client";
/** The sign-in page: its state, the ways of signing in and what happens after; the views are in `_login-parts.tsx`. */
import Link from "next/link";
import { usePortal, beginPortalLogin } from "@/lib/portal";
import { useRouter } from "next/navigation";
import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  isMfaChallenge,
  type AccountChoice,
  type AuthMethods,
  type AuthResponse,
  type MfaChallenge,
  type OAuthProvider,
  type SignInResult,
  type SsoSignInOption,
} from "@academy/contracts";
import { AuthCard, SignInHelp } from "@/components/auth-card";
import { SecondStep } from "@/components/second-step";
import { betaBadge } from "@/components/beta-code-field";
import { offersNewAccount } from "@/lib/account-choices";
import { NeutralMascot } from "@/components/mascot/neutral";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api, ApiRequestError, setApiUrl } from "@/lib/api";
import { fragmentParams, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { passkeyCancelled, passkeysSupported, signInWithPasskey } from "@/lib/passkeys";
import {
  choicesElement,
  companyButtonElement,
  companyOptionsElement,
  FALLBACK_METHODS,
  formElement,
  landingPath,
  type LoginView,
  type Mode,
  nextPath,
  passkeyElement,
  socialElement,
  subtitleOf,
  switchElement,
  titleOf,
} from "./_login-parts";

export default function LoginPage() {
  const { context } = usePortal();
  const portalStarted = useRef(false);
  const { signIn, session, ready } = useAuth();
  const { t, locale, maybe } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [methods, setMethods] = useState<AuthMethods | null>(null);
  const [mode, setMode] = useState<Mode>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  const [passkeys, setPasskeys] = useState(false);
  /** The passkey window closed without a passkey: perhaps it lives on another device. */
  const [passkeyMissed, setPasskeyMissed] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The company sign-ins of the organisation in ?org= (its own sign-in link). */
  const [companyOptions, setCompanyOptions] = useState<SsoSignInOption[]>([]);
  /** The organisation in ?org=: this page signs in its own accounts only (ADR 0023). */
  const [org, setOrg] = useState<{ slug: string; name: string } | null>(null);
  /** Opened by an organisation's own sign-in link (?org=), found or not: no way to a new account there. */
  const [orgLink, setOrgLink] = useState(false);
  /** The accounts one email and password opened: the person picks one. */
  const [choices, setChoices] = useState<AccountChoice[] | null>(null);
  useEffect(() => {
    if (context.custom && !portalStarted.current) {
      portalStarted.current = true;
      void beginPortalLogin(context, nextPath()).catch(() => setError(t("branding.loginFailed")));
    }
  }, [context, t]);

  useEffect(() => {
    // ?add=1: another account signs in beside the one already signed in (Account menu → Add another account).
    if (!context.custom && ready && session && !new URLSearchParams(window.location.search).has("add"))
      router.replace(nextPath());
  }, [context.custom, ready, session, router]);

  useEffect(() => setPasskeys(passkeysSupported()), []);

  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("org");
    setOrgLink(!!slug);
    if (slug)
      api.orgSignIn(slug).then(
        (r) => (setCompanyOptions(r.options), setOrg({ slug, name: r.organisation.name })),
        () => setCompanyOptions([]),
      );
  }, []);

  useEffect(() => {
    api.authMethods().then(setMethods, () => setMethods(FALLBACK_METHODS));
    // Errors handed back from a sign-in with Google, Microsoft or GitHub.
    const params = fragmentParams();
    const code = params.get("error");
    if (!code) return;
    window.history.replaceState(null, "", window.location.pathname);
    const cell = params.get("cell");
    const provider = params.get("provider") as OAuthProvider | null;
    if (code === "other_region" && cell && provider) {
      // The organisation lives in another region: continue there.
      setApiUrl(cell);
      window.location.assign(api.oauthStartUrl(provider));
      return;
    }
    setError(maybe(`errors.${code}`) ?? t("errors.generic"));
  }, [t, maybe]);

  const done = (s: AuthResponse) => {
    signIn(s);
    // A password from before the current rules: ask for a new one first.
    router.replace(landingPath(s));
  };
  const finish = (r: SignInResult) => (isMfaChallenge(r) ? setChallenge(r) : done(r));

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      // A start password from an administrator: on to choosing an own one.
      const link =
        err instanceof ApiRequestError && err.code === "password_change_required"
          ? (err.details as { link?: string } | undefined)?.link
          : undefined;
      if (link?.startsWith("/")) return window.location.assign(link.replace("#", "?start=1#"));
      if (!passkeyCancelled(err)) setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  /** One email may have several accounts: the password decides, else the person picks one. */
  const signInTo = (to: { tenantSlug?: string; platform?: boolean }) =>
    run(async () => {
      try {
        finish(await api.login(email.trim(), password, to));
      } catch (err) {
        const accounts =
          err instanceof ApiRequestError && err.code === "choose_account"
            ? (err.details as { accounts?: AccountChoice[] } | undefined)?.accounts
            : undefined;
        if (!accounts) throw err;
        setChoices(accounts);
      }
    });
  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    setChoices(null);
    void signInTo(org ? { tenantSlug: org.slug } : {});
  };
  const submitLink = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (mode === "forgot") await api.requestPasswordReset(email.trim(), locale, org?.slug);
      else await api.requestMagicLink(email.trim(), locale, org?.slug);
      setSentTo(email.trim());
    });
  };
  const submitCompany = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => window.location.assign((await api.ssoDiscover(email.trim())).startUrl));
  };
  const passkeySignIn = () =>
    run(async () => {
      setPasskeyMissed(false);
      try {
        done(await signInWithPasskey(email.trim()));
      } catch (err) {
        // Browsers don't say whether the person cancelled or this device has no passkey for the site.
        if (passkeyCancelled(err)) setPasskeyMissed(true);
        throw err;
      }
    });
  const submitDev = (slug: string, devEmail: string) =>
    void run(async () => done(await api.devLogin({ tenantSlug: slug.trim(), email: devEmail.trim() })));

  if (challenge) return <SecondStep challenge={challenge} onDone={done} />;

  const title = titleOf(t, mode);
  const subtitle = subtitleOf(t, mode, org);
  const view: LoginView = {
    t,
    mode,
    setMode,
    setError,
    methods,
    companyOptions,
    choices,
    sentTo,
    setSentTo,
    busy,
    error,
    email,
    setEmail,
    password,
    setPassword,
    signInTo,
    submit: { password: submitPassword, link: submitLink, company: submitCompany },
    passkeys,
    passkeyMissed,
    passkeySignIn,
  };

  if (context.custom)
    return (
      <AuthCard title={t("auth.callback.signingIn")}>
        <ErrorText error={error} />
        {t("common.loading")}
      </AuthCard>
    );
  return (
    <AuthCard
      title={title}
      subtitle={subtitle}
      // The closed beta only while the server says so (ADR 0401), from the same source as the code field.
      badge={betaBadge(methods, t("auth.login.beta"))}
      // Signed out: the neutral figure only, never the operator's set (ADR 0365, 0368).
      figure={<NeutralMascot slot="pose.hello" size={44} />}
      footer={
        <div className="space-y-2">
          {/* One way to a new account; the page after it says which accounts there are (student or organisation). */}
          {offersNewAccount(methods, orgLink || !!org) && (
            <p>
              {t("auth.login.noAccount")}{" "}
              <Link className="font-medium text-brand-600 hover:underline" href="/create-account">
                {t("auth.login.createAccount")}
              </Link>
            </p>
          )}
          <p className="text-xs">{t("auth.login.invitedHint")}</p>
        </div>
      }
    >
      <div className="space-y-5">
        {companyOptionsElement(view)}
        {socialElement(view)}

        {choicesElement(view)}

        {formElement(view)}

        {passkeyElement(view)}

        {companyButtonElement(view)}

        {switchElement(view)}

        {methods?.devLogin && mode === "password" && !sentTo && <DevLogin busy={busy} onSubmit={submitDev} />}
        <SignInHelp methods={methods} />
      </div>
    </AuthCard>
  );
}

/** Signing in without a password, in development only (AUTH_MODE=dev). */
function DevLogin({ busy, onSubmit }: { busy: boolean; onSubmit: (slug: string, email: string) => void }) {
  const { t } = useI18n();
  const [dev, setDev] = useState({ open: false, slug: "", email: "" });
  return (
    <details
      className="rounded-lg border border-dashed border-slate-300 p-3 text-sm dark:border-slate-700"
      open={dev.open}
      onToggle={(e) => setDev((d) => ({ ...d, open: (e.target as HTMLDetailsElement).open }))}
    >
      <summary className="cursor-pointer text-slate-500">{t("auth.login.dev")}</summary>
      <form onSubmit={(e: FormEvent) => (e.preventDefault(), onSubmit(dev.slug, dev.email))} className="mt-3 space-y-3">
        <p className="text-xs text-slate-500">{t("auth.login.devHint")}</p>
        <Field label={t("auth.login.organisation")}>
          <Input
            required
            value={dev.slug}
            onChange={(e) => setDev((d) => ({ ...d, slug: e.target.value }))}
            placeholder="acme"
          />
        </Field>
        <Field label={t("auth.email")}>
          <Input
            required
            type="email"
            value={dev.email}
            onChange={(e) => setDev((d) => ({ ...d, email: e.target.value }))}
          />
        </Field>
        <Button type="submit" variant="secondary" disabled={busy} className="w-full">
          {t("auth.login.dev")}
        </Button>
      </form>
    </details>
  );
}
