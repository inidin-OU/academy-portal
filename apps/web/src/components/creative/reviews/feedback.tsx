"use client";
/** The comments on a reviewed version: the form for a new one and the list with places, regions and resolving. */
import { isSceneAnchor, type CreativeReview } from "@academy/contracts";
import { Badge, Button, Card, Field, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { regionOf, type Anchor, type CreativeClient, type ReviewFocus, type RunAction } from "./common";

/** Lists the comments in order; the page keeps the draft text and anchor, and saves through `run`. */
export function ReviewFeedback({
  spaceId,
  data,
  busy,
  body,
  anchor,
  client,
  run,
  setData,
  setBody,
  setAsset,
  setAnchor,
  setFocus,
}: {
  spaceId: string;
  data: CreativeReview;
  busy: boolean;
  body: string;
  anchor: Anchor;
  client: CreativeClient;
  run: RunAction;
  setData: (d: CreativeReview) => void;
  setBody: (b: string) => void;
  setAsset: (id: string | null) => void;
  setAnchor: (a: Anchor) => void;
  setFocus: (f: ReviewFocus) => void;
}) {
  const { t, dateTime } = useI18n();
  return (
    <Card className="space-y-4">
      <h3 className="font-semibold">{t("creative.reviews.feedback")}</h3>
      {data.version.canComment && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              setData(await client.feedback(spaceId, data.version.id, { body, anchor }));
              setBody("");
              setAnchor(null);
            });
          }}
        >
          <Field label={t("creative.reviews.comment")}>
            <Textarea
              required
              maxLength={5000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={busy}
            />
          </Field>
          {anchor && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span>
                {isSceneAnchor(anchor)
                  ? t("creative.reviews.place")
                  : `${t("creative.reviews.region")} · ${t("creative.reviews.page")} ${anchor.page}`}
              </span>
              <Button type="button" variant="ghost" onClick={() => setAnchor(null)}>
                {t("creative.reviews.clearRegion")}
              </Button>
            </div>
          )}
          <Button disabled={busy || !body.trim()}>{t("creative.reviews.send")}</Button>
        </form>
      )}
      {!data.feedback.length && <p className="text-sm text-slate-500">{t("creative.reviews.noFeedback")}</p>}
      <ol className="space-y-3">
        {data.feedback.map((f, i) => (
          <li key={f.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                {i + 1}. {f.authorName ?? t("creative.artifacts.formerMember")} · {dateTime(f.createdAt)}
              </span>
              {f.resolved && <Badge>{t("creative.reviews.resolved")}</Badge>}
            </div>
            <p className="my-2 whitespace-pre-wrap break-words text-sm">{f.body}</p>
            <div className="flex flex-wrap gap-2">
              {isSceneAnchor(f.anchor) ? (
                <Button
                  variant="ghost"
                  onClick={() =>
                    setFocus({
                      at: f.anchor as { x: number; y: number; width: number; height: number },
                      n: Date.now(),
                    })
                  }
                >
                  {t("creative.reviews.place")} {i + 1}
                </Button>
              ) : (
                regionOf(f.anchor) && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      const r = regionOf(f.anchor)!;
                      setAsset(r.assetId);
                      setAnchor(r);
                    }}
                  >
                    {t("creative.reviews.region")} · {t("creative.reviews.page")} {regionOf(f.anchor)!.page}
                  </Button>
                )
              )}
              {f.canResolve && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      setData(await client.resolveFeedback(spaceId, data.version.id, f.id, f.revision, !f.resolved)),
                    )
                  }
                >
                  {t(f.resolved ? "creative.reviews.reopen" : "creative.reviews.resolve")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
