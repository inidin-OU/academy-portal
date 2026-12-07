"use client";
/** The reviewed version itself: its content with the canvas places of the comments, and its files. */
import { isSceneAnchor, type CreativeReview } from "@academy/contracts";
import { Badge, Button, Card } from "@/components/ui";
import { saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { CreativeVersionContent } from "../version-content";
import type { Anchor, CreativeClient, ReviewFocus, RunAction } from "./common";

/**
 * Shows the version with its marks; marking a place sets the draft anchor, opening a file clears it and picks the
 * file.
 */
export function ReviewedVersion({
  token,
  spaceId,
  data,
  busy,
  focus,
  anchor,
  client,
  run,
  setAsset,
  setAnchor,
}: {
  token: string;
  spaceId: string;
  data: CreativeReview;
  busy: boolean;
  focus: ReviewFocus | null;
  anchor: Anchor;
  client: CreativeClient;
  run: RunAction;
  setAsset: (id: string | null) => void;
  setAnchor: (a: Anchor) => void;
}) {
  const { t } = useI18n();
  return (
    <Card className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        <Badge>
          {t("creative.artifacts.version")} {data.version.number}
        </Badge>
        <Badge>{t(data.version.canComment ? "creative.reviews.canComment" : "creative.artifacts.readOnly")}</Badge>
      </div>
      <h3 className="break-words font-semibold">{data.version.title}</h3>
      <CreativeVersionContent
        key={data.version.id}
        kind={data.version.kind}
        content={data.content}
        title={data.version.title}
        place={{ token, spaceId, artifactId: data.version.artifactId, versionId: data.version.id }}
        marking={{
          canMark: data.version.canComment,
          onMark: (r) => {
            setAsset(null);
            setAnchor({ kind: "scene", ...r });
          },
          focus,
          marks: [
            ...data.feedback.flatMap((f, i) =>
              isSceneAnchor(f.anchor)
                ? [
                    {
                      id: f.id,
                      n: i + 1,
                      x: f.anchor.x,
                      y: f.anchor.y,
                      width: f.anchor.width,
                      height: f.anchor.height,
                      state: f.resolved ? ("resolved" as const) : ("open" as const),
                    },
                  ]
                : [],
            ),
            ...(isSceneAnchor(anchor)
              ? [
                  {
                    id: "draft",
                    x: anchor.x,
                    y: anchor.y,
                    width: anchor.width,
                    height: anchor.height,
                    state: "draft" as const,
                  },
                ]
              : []),
          ],
        }}
      />
      <div className="flex flex-wrap gap-2">
        {data.manifest.map((f) => (
          <div key={f.id} className="flex min-w-0 flex-wrap gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => saveBlob(await client.reviewAsset(spaceId, data.version.id, f.id), f.filename))
              }
            >
              {t("creative.artifacts.download")}: {f.filename}
            </Button>
            {["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(f.mime) && (
              <Button
                variant="secondary"
                onClick={() => {
                  setAsset(f.id);
                  setAnchor(null);
                }}
              >
                {t("creative.reviews.preview")}: {f.filename}
              </Button>
            )}
          </div>
        ))}
      </div>
      <p className="break-all font-mono text-xs text-slate-500">SHA-256: {data.version.sha256}</p>
    </Card>
  );
}
