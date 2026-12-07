"use client";

import { useEffect, useRef, useState } from "react";
import type { CourseSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { Button, Card, ErrorText } from "@/components/ui";
import { LaunchShell, useLaunch } from "@/components/launch";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { isWebAddress } from "@/lib/web-address";

/**
 * LTI deep linking: an instructor in the LMS picks an Academy course to add.
 * The signed response goes back to the LMS as a form POST (field `JWT`), as
 * the spec requires.
 */
export default function LtiDeepLinkPage() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [state, setState] = useState<{ token: string; contextId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [response, setResponse] = useState<{ returnUrl: string; jwt: string } | null>(null);

  // Submit once React has rendered the form with the LMS's URL and the signed response.
  useEffect(() => {
    if (response) form.current?.submit();
  }, [response]);

  const launchError = useLaunch((session, params) => {
    const contextId = params.get("context") ?? "";
    setState({ token: session.token, contextId });
    api
      .listCourses(session.token)
      .then((r) => setCourses(r.courses.filter((c) => c.status === "published")))
      .catch((e) => setError(errorText(e)));
  });

  async function pick(course: CourseSummary) {
    if (!state) return;
    setBusy(course.id);
    setError(null);
    try {
      const res = await api.deepLink(state.token, state.contextId, course.id);
      setResponse(res);
    } catch (e) {
      setError(errorText(e));
      setBusy(null);
    }
  }

  return (
    <LaunchShell title={t("launch.deepLinkTitle")}>
      <ErrorText error={launchError ?? error} />
      {courses === null && !launchError && <p className="text-sm text-slate-500">{t("launch.loadingCourses")}</p>}
      {courses?.length === 0 && <p className="text-sm text-slate-500">{t("launch.noCourses")}</p>}
      <div className="space-y-2 text-left">
        {courses?.map((c) => (
          <Card key={c.id} className="flex items-center justify-between gap-4 p-4">
            <div>
              <p className="font-medium">{c.title}</p>
              {c.summary && <p className="text-sm text-slate-500">{c.summary}</p>}
            </div>
            <Button disabled={busy !== null} onClick={() => pick(c)}>
              {busy === c.id ? t("launch.adding") : t("launch.addCourse")}
            </Button>
          </Card>
        ))}
      </div>
      {response && isWebAddress(response.returnUrl) && (
        <form ref={form} method="POST" action={response.returnUrl} className="hidden">
          <input type="hidden" name="JWT" value={response.jwt} />
        </form>
      )}
    </LaunchShell>
  );
}
