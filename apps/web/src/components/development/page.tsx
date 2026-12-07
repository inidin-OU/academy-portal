"use client";

/** Skills and job profiles, by who looks (ADR 0135): the page and its tabs. */
import { useEffect, useState } from "react";
import type { JobProfileOptions } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, PageHeading } from "@/components/ui";
import { TabBar, useTab } from "@/components/tabs";
import { PersonPanel } from "./person";
import { MatrixPanel } from "./matrix";
import { ProfileEditor } from "./profile-editor";

/**
 * Skills and job profiles, by who looks (ADR 0135): one's own profile under Lernen ("self"), the
 * team comparison and the job profiles under Personalentwicklung ("team", managers and HR).
 */
export function DevelopmentPage({ area }: { area: "self" | "team" }) {
  const { session } = useAuth();
  return session ? <Development key={session.token} token={session.token} me={session.user.id} area={area} /> : null;
}
export const VIEWS = ["team", "profiles"] as const;
export const HEADING = {
  self: { title: "development.mineTitle", intro: "development.mineIntro" },
  team: { title: "development.title", intro: "development.intro" },
} as const;
export function Development({ token, me, area }: { token: string; me: string; area: "self" | "team" }) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [options, setOptions] = useState<JobProfileOptions | null>(null),
    [error, setError] = useState<string | null>(null);
  // The view is kept in the address (#team, #profiles); a person opened from the team lies above it.
  const [view, setView] = useTab(VIEWS),
    [person, setPerson] = useState<string | null>(area === "self" ? me : null),
    [version, setVersion] = useState(0);
  const [reset, setReset] = useState(0);
  useEffect(() => {
    let live = true;
    api.jobProfiles.options(token).then(
      (v) => {
        if (live) setOptions(v);
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [token, version, errorText]);
  // HR without people of their own sees the job profiles.
  const shown = options?.canReview === false && options.canManage ? "profiles" : view;
  const tab = person ? "self" : shown;
  const refresh = () => {
    setVersion((v) => v + 1);
    setReset((v) => v + 1);
    setError(null);
  };
  return (
    <div className="space-y-6">
      <PageHeading
        title={t(HEADING[area].title)}
        intro={t(HEADING[area].intro)}
        actions={
          <Button variant="ghost" onClick={refresh}>
            {t("development.refresh")}
          </Button>
        }
      />
      <ErrorText error={error} />
      {area === "team" && (
        <TabBar
          tabs={[
            ...(options?.canReview ? [{ id: "team" as const, label: t("development.team") }] : []),
            ...(options?.canManage ? [{ id: "profiles" as const, label: t("development.profiles") }] : []),
          ]}
          value={shown}
          onChange={(id) => {
            setPerson(null);
            setView(id);
          }}
          label={t("development.views")}
        />
      )}
      {area === "team" && person && (
        <Button variant="ghost" className="-ml-2" onClick={() => setPerson(null)}>
          ← {t("development.team")}
        </Button>
      )}
      {options && person && (
        <PersonPanel key={person + ":" + version} token={token} userId={person} options={options} />
      )}
      {options && tab === "team" && (
        <MatrixPanel key={reset} token={token} me={me} options={options} open={(id) => setPerson(id)} />
      )}
      {options && tab === "profiles" && (
        <ProfileEditor key={reset} token={token} options={options} changed={() => setVersion((v) => v + 1)} />
      )}
    </div>
  );
}
