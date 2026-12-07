"use client";

import { ErrorText } from "@/components/ui";
import { CMI5_SESSION_KEY, LaunchShell, useLaunch, useRedirectAfterLaunch } from "@/components/launch";
import { useI18n } from "@/lib/i18n";

export default function Cmi5LaunchPage() {
  const { t } = useI18n();
  const go = useRedirectAfterLaunch();
  const error = useLaunch((_, params) => {
    // Remembered for this tab only, so the app can offer "Exit to your LMS" (cmi5 "terminated").
    const session = params.get("session");
    try {
      if (session) sessionStorage.setItem(CMI5_SESSION_KEY, session);
    } catch {
      /* storage blocked (private mode): not kept */
    }
    go(params.get("next"));
  });
  return (
    <LaunchShell title={error ? t("launch.activityFailed") : t("launch.openingActivity")}>
      <ErrorText error={error} />
    </LaunchShell>
  );
}
