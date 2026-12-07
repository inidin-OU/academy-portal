"use client";

import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { ReportButton } from "@/components/report-content";
import { CreativeVersionContent } from "../version-content";
import { imageToBoard } from "../to-board";
import { Button, Card, Field, Input } from "@/components/ui";
import { saveBlob } from "@/lib/api";
import { askConfirm } from "@/components/dialogs";
import { SharingEditor } from "./editors";
import type { View } from "./use-view";

/** What can be done with the chosen work: versions, review, sharing, archiving, deleting. */
export function ArtifactActions({ v, data }: { v: View; data: NonNullable<View["data"]> }) {
  const {
    space,
    setData,
    setDirty,
    setSelected,
    setVersions,
    busy,
    setTextPending,
    setEditorEpoch,
    dirty,
    client,
    t,
    run,
    apply,
  } = v;
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Button
          variant="ghost"
          disabled={busy || dirty}
          onClick={() =>
            void run(async () => {
              const current = await client.artifact(space.id, data.artifact.id);
              saveBlob(
                new Blob(
                  [
                    JSON.stringify(
                      {
                        format: "academy.creative/1",
                        artifact: current.artifact,
                        content: current.content,
                        assets: current.assets,
                      },
                      null,
                      2,
                    ),
                  ],
                  { type: "application/json" },
                ),
                "creative-" + data.artifact.id + ".json",
              );
            })
          }
        >
          {t("creative.artifacts.exportDraft")}
        </Button>
        <Button
          variant="secondary"
          disabled={busy || dirty || !data.artifact.editable}
          onClick={() =>
            void run(async () => {
              await client.saveVersion(space.id, data.artifact.id, data.artifact.revision);
              setVersions((await client.versions(space.id, data.artifact.id)).versions);
            })
          }
        >
          {t("creative.artifacts.snapshot")}
        </Button>
        {!data.artifact.mine && (
          <ReportButton kind="creative_artifact" id={data.artifact.id} label={data.artifact.title} />
        )}
        {data.artifact.mine && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (await askConfirm(t("creative.artifacts.deleteConfirm")))
                void run(async () => {
                  await client.deleteArtifact(space.id, data.artifact.id, data.artifact.revision);
                  setSelected(null);
                  setData(null);
                  setDirty(false);
                });
            }}
          >
            {t("creative.artifacts.delete")}
          </Button>
        )}
        {data.artifact.mine && (
          <Button
            variant="ghost"
            disabled={busy || dirty || (data.artifact.archived && space.status !== "active")}
            onClick={() =>
              void run(async () =>
                apply(
                  await client.saveArtifact(space.id, data.artifact.id, {
                    revision: data.artifact.revision,
                    archived: !data.artifact.archived,
                  }),
                ),
              )
            }
          >
            {t(data.artifact.archived ? "creative.reopen" : "creative.archive")}
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (!dirty || (await askConfirm(t("creative.artifacts.discard"))))
              void run(async () => {
                apply(await client.artifact(space.id, data.artifact.id));
                setTextPending(false);
                setEditorEpoch((n) => n + 1);
                setVersions((await client.versions(space.id, data.artifact.id)).versions);
              });
          }}
        >
          {t("creative.artifacts.reload")}
        </Button>
      </div>
      {dirty && (
        <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
          {t("creative.artifacts.unsaved")}
        </p>
      )}
    </>
  );
}

/** The chosen work's files. */
export function FilesCard({ v, data }: { v: View; data: NonNullable<View["data"]> }) {
  const { space, onOpenArtifact, busy, aiUpload, setAiUpload, dirty, author, client, t, run, apply, download } = v;
  return (
    <>
      <Card className="space-y-3">
        <h3 className="font-semibold">{t("creative.artifacts.files")}</h3>
        <p className="text-sm text-slate-500">{t("creative.artifacts.fileHint")}</p>
        <ul className="space-y-2">
          {data.assets.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-all text-sm">
                {f.filename} <span className="text-slate-500">({Math.ceil(f.bytes / 1024)} KB)</span>{" "}
                <AiFileBadge ai={f.aiGenerated} />
              </span>
              <span className="flex flex-wrap gap-2">
                {author && ["image/png", "image/jpeg", "image/webp"].includes(f.mime) && (
                  <Button
                    variant="ghost"
                    disabled={busy || dirty}
                    onClick={() =>
                      void run(async () => {
                        const board = await imageToBoard(
                          client,
                          space.id,
                          data.artifact,
                          f,
                          `${data.artifact.title} · ${t("creative.artifacts.kinds.whiteboard")}`,
                        );
                        if (onOpenArtifact) onOpenArtifact(board, "whiteboard");
                      })
                    }
                  >
                    {t("creative.artifacts.toBoard")}
                  </Button>
                )}
                <Button variant="secondary" disabled={busy} onClick={() => void run(() => download(f.id, f.filename))}>
                  {t("creative.artifacts.download")}
                </Button>
              </span>
            </li>
          ))}
        </ul>
        {data.artifact.editable && (
          <Field label={t("creative.artifacts.upload")}>
            <Input
              type="file"
              disabled={busy || dirty}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file)
                  void run(async () => {
                    if (!file.size || file.size > 25 * 1024 * 1024) throw new Error(t("creative.artifacts.fileHint"));
                    apply(await client.uploadAsset(space.id, data.artifact.id, data.artifact.revision, file, aiUpload));
                  });
              }}
            />
            <AiUploadCheck checked={aiUpload} onChange={setAiUpload} disabled={busy || dirty} className="mt-2" />
          </Field>
        )}
      </Card>
    </>
  );
}

/** Handing in for a project, and the project of one's own work. */
export function ProjectNotes({ v, data }: { v: View; data: NonNullable<View["data"]> }) {
  const { space, members, busy, dirty, client, t, run, apply } = v;
  return (
    <>
      {data.artifact.mine && data.artifact.projectId && !["owner", "trainer"].includes(space.myRole) && (
        <Card>
          <p className="text-sm text-slate-500">{t("creative.artifacts.projectSharing")}</p>
        </Card>
      )}
      {data.artifact.mine && (!data.artifact.projectId || ["owner", "trainer"].includes(space.myRole)) && (
        <SharingEditor
          key={
            data.artifact.id +
            ":" +
            data.artifact.visibility +
            ":" +
            data.artifact.spaceRole +
            ":" +
            JSON.stringify(data.shares)
          }
          data={data}
          members={members}
          disabled={busy || dirty}
          save={(body) =>
            run(async () =>
              apply(
                await client.shareArtifact(space.id, data.artifact.id, {
                  revision: data.artifact.revision,
                  ...body,
                }),
              ),
            )
          }
        />
      )}
    </>
  );
}

/** The chosen work's versions and their reviews. */
export function VersionsCard({ v, data }: { v: View; data: NonNullable<View["data"]> }) {
  const {
    token,
    space,
    onReview,
    snapshot,
    setSnapshot,
    setReviewId,
    versions,
    busy,
    client,
    t,
    dateTime,
    run,
    download,
  } = v;
  return (
    <>
      <Card className="space-y-3">
        <h3 className="font-semibold">{t("creative.artifacts.versions")}</h3>
        <p className="text-sm text-slate-500">{t("creative.artifacts.versionHint")}</p>
        {!versions.length && <p className="text-sm">{t("creative.artifacts.noVersions")}</p>}
        <ul className="space-y-2">
          {versions.map((v) => (
            <li key={v.id}>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void run(async () => setSnapshot(await client.version(space.id, data.artifact.id, v.id)))
                }
              >
                {t("creative.artifacts.version")} {v.number} · {dateTime(v.createdAt)}
              </Button>
            </li>
          ))}
        </ul>
        {snapshot && (
          <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="break-words font-semibold">
              {snapshot.version.title} · {t("creative.artifacts.version")} {snapshot.version.number}
            </h4>
            <CreativeVersionContent
              key={snapshot.version.id}
              kind={snapshot.version.kind}
              content={snapshot.content}
              title={snapshot.version.title}
              place={{ token, spaceId: space.id, artifactId: data.artifact.id, versionId: snapshot.version.id }}
            />
            {snapshot.manifest.map((f) => (
              <Button
                key={f.id}
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => download(f.id, f.filename))}
              >
                {f.filename}
              </Button>
            ))}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                saveBlob(
                  new Blob([JSON.stringify({ format: "academy.creative.version/1", ...snapshot }, null, 2)], {
                    type: "application/json",
                  }),
                  "creative-version-" + snapshot.version.id + ".json",
                )
              }
            >
              {t("creative.artifacts.exportVersion")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                if (onReview) {
                  onReview(snapshot.version.id);
                  return;
                }
                setReviewId(snapshot.version.id);
                document.getElementById("creative-reviews")?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              {t("creative.reviews.open")}
            </Button>
            <p className="break-all font-mono text-xs text-slate-500">SHA-256: {snapshot.version.sha256}</p>
          </div>
        )}
      </Card>
    </>
  );
}
