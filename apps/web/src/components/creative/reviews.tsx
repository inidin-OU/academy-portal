"use client";
/**
 * The review of kept versions in a Creative Space: picking a version, its content, files, sharing and comments.
 * The page's state and the loading of versions live here; the parts in ./reviews draw the sections (the variant
 * card and the file preview keep their own state).
 */
import { useCallback, useEffect, useState } from "react";
import type { CreativeMember, CreativeReview, CreativeReviewSummary, CreativeSpace } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Select } from "@/components/ui";
import { CreativePerception } from "./perception";
import { VersionSharing } from "./version-sharing";
import { regionOf, type Anchor, type ReviewFocus } from "./reviews/common";
import { CreateVariant } from "./reviews/create-variant";
import { ReviewFeedback } from "./reviews/feedback";
import { ReviewAsset } from "./reviews/review-asset";
import { ReviewedVersion } from "./reviews/version";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The reviews section of a space: the selected version is opened from `selected`, and `refresh` reloads the list. */
export function CreativeReviews({
  token,
  space,
  members,
  selected,
  onSelect,
  refresh,
  onVariant,
}: {
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
  selected: string | null;
  onSelect: (id: string) => void;
  refresh: number;
  onVariant: () => void;
}) {
  const { t } = useI18n(),
    errorText = useErrorText(),
    client = api.creative(token);
  const [versions, setVersions] = useState<CreativeReviewSummary[]>([]),
    [data, setData] = useState<CreativeReview | null>(null);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [reload, setReload] = useState(0);
  const [body, setBody] = useState(""),
    [asset, setAsset] = useState<string | null>(null),
    [anchor, setAnchor] = useState<Anchor>(null),
    [focus, setFocus] = useState<ReviewFocus | null>(null);
  useEffect(() => {
    let active = true;
    void api
      .creative(token)
      .reviews(space.id)
      .then(
        (r) => {
          if (active) setVersions(r.versions);
        },
        (e) => {
          if (active) setError(errorText(e));
        },
      );
    return () => {
      active = false;
    };
  }, [token, space.id, refresh, reload, errorText]);
  useEffect(() => {
    let active = true;
    setData(null);
    setAsset(null);
    setAnchor(null);
    setBody("");
    setError(null);
    if (selected)
      void api
        .creative(token)
        .review(space.id, selected)
        .then(
          (d) => {
            if (active) {
              setData(d);
              setVersions((list) => (list.some((v) => v.id === d.version.id) ? list : [d.version, ...list]));
            }
          },
          (e) => {
            if (active) setError(errorText(e));
          },
        );
    return () => {
      active = false;
    };
  }, [token, space.id, selected, reload, errorText]);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  return (
    <section id="creative-reviews" className="scroll-mt-24 space-y-4" aria-label={t("creative.reviews.title")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("creative.reviews.title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("creative.reviews.hint")}</p>
        </div>
        <Button variant="ghost" disabled={busy} onClick={() => setReload((n) => n + 1)}>
          {t("creative.reviews.reload")}
        </Button>
      </div>
      <ErrorText error={error} />
      <Card>
        <Field label={t("creative.reviews.select")}>
          <Select
            value={selected ?? ""}
            onChange={(e) => {
              if (e.target.value) onSelect(e.target.value);
            }}
          >
            <option value="">{t("creative.reviews.select")}</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title} · {t("creative.artifacts.version")} {v.number}
                {v.mine ? " · " + t("creative.artifacts.mine") : ""}
              </option>
            ))}
          </Select>
        </Field>
        {!versions.length && <p className="mt-2 text-sm text-slate-500">{t("creative.reviews.empty")}</p>}
      </Card>
      {data && (
        <>
          <ReviewedVersion
            token={token}
            spaceId={space.id}
            data={data}
            busy={busy}
            focus={focus}
            anchor={anchor}
            client={client}
            run={run}
            setAsset={setAsset}
            setAnchor={setAnchor}
          />
          {data.version.canDerive && (
            <CreateVariant
              key={data.version.id}
              token={token}
              spaceId={space.id}
              versionId={data.version.id}
              sourceTitle={data.version.title}
              onCreated={onVariant}
            />
          )}
          {asset && (
            <ReviewAsset
              key={data.version.id + asset}
              token={token}
              spaceId={space.id}
              data={data}
              assetId={asset}
              anchor={regionOf(anchor)}
              onAnchor={setAnchor}
            />
          )}
          {data.sharing && (
            <VersionSharing
              key={data.version.id + ":" + data.sharing.revision}
              value={data.sharing}
              members={members}
              disabled={busy}
              save={async (value) => setData(await client.shareVersion(space.id, data.version.id, value))}
            />
          )}
          <CreativePerception
            key={data.version.id}
            token={token}
            spaceId={space.id}
            versionId={data.version.id}
            canCreate={data.version.mine && data.version.canComment}
          />
          <ReviewFeedback
            spaceId={space.id}
            data={data}
            busy={busy}
            body={body}
            anchor={anchor}
            client={client}
            run={run}
            setData={setData}
            setBody={setBody}
            setAsset={setAsset}
            setAnchor={setAnchor}
            setFocus={setFocus}
          />
        </>
      )}
    </section>
  );
}
