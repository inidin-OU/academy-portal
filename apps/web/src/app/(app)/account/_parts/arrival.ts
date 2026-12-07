/**
 * What the account page does when it is opened from a redirect: the two-step or outdated-password requirement in
 * the query, or the return from connecting a sign-in account in the fragment.
 */
import type { OAuthProvider } from "@academy/contracts";
import { fragmentParams } from "@/lib/auth";
import type { useI18n } from "@/lib/i18n";

type I18n = ReturnType<typeof useI18n>;

/** The page's setters and texts that an arrival from a redirect changes. */
export type ArrivalContext = {
  t: I18n["t"];
  maybe: I18n["maybe"];
  setTab: (tab: "security") => void;
  setError: (error: string) => void;
  setNotice: (notice: string) => void;
  setDialog: (dialog: "password") => void;
};

/** Reads the query and fragment once: opens the security part with the reason, and clears the address. */
export function applyArrival({ t, maybe, setTab, setError, setNotice, setDialog }: ArrivalContext): void {
  const params = fragmentParams();
  const connected = params.get("connected");
  const err = params.get("error");
  if (new URLSearchParams(window.location.search).get("twofactor") === "required") {
    // An administrator of the platform or an organisation, who must use two-step sign-in.
    window.history.replaceState(null, "", `${window.location.pathname}#security`);
    setTab("security");
    setError(t("account.twoFactorRequired"));
  }
  if (new URLSearchParams(window.location.search).get("password") === "outdated") {
    // Signed in with a password from before the current rules.
    window.history.replaceState(null, "", `${window.location.pathname}#security`);
    setTab("security");
    setError(t("account.passwordOutdated"));
    setDialog("password");
  }
  if (connected || err) {
    window.history.replaceState(null, "", window.location.pathname);
    setTab("security"); // back from connecting a sign-in account
  }
  if (connected) setNotice(t("account.connectedOk", { provider: t(`auth.providers.${connected as OAuthProvider}`) }));
  if (err) setError(maybe(`errors.${err}`) ?? t("errors.generic"));
}
