"use client";

import { ErrorText } from "@/components/ui";
import { LaunchShell, useLaunch, useRedirectAfterLaunch } from "@/components/launch";
import { useI18n } from "@/lib/i18n";

export default function LtiLaunchPage() {
  const { t } = useI18n();
  const go = useRedirectAfterLaunch();
  const error = useLaunch((_, params) => go(params.get("next")));
  return (
    <LaunchShell title={error ? t("launch.courseFailed") : t("launch.openingCourse")}>
      <ErrorText error={error} />
    </LaunchShell>
  );
}
