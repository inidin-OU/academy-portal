"use client";

import { CreativeBoard } from "../board";
import { CreativeMermaid } from "../mermaid";
import { DRAFT_DRAG, draftEmpty, sendToCanvas } from "../canvas-drafts";
import { CreativeDocument } from "../document";
import { CreativeProtocol } from "../protocol";
import { CreativeCanvasDoc } from "../canvas-doc";
import type { CreativeArtifactKind } from "@academy/contracts";
import { Badge, Button, Card, Field, Input, Select } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { DraftEditor } from "./editors";
import type { View } from "./use-view";

/** Making a new piece of work: its kind, name and project. */
export function AuthorCard({ v }: { v: View }) {
  const {
    space,
    drafts,
    projects,
    title,
    setTitle,
    setSelected,
    busy,
    kind,
    setKind,
    projectId,
    setProjectId,
    dirty,
    made,
    author,
    client,
    t,
    run,
  } = v;
  return (
    <>
      {author && (
        <Card>
          {drafts && <p className="mb-3 text-sm text-slate-500">{t("creative.artifacts.draftsCreateHint")}</p>}
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (dirty && !(await askConfirm(t("creative.artifacts.discard")))) return;
              void run(async () => {
                const d = await client.createArtifact(space.id, { title, kind, projectId: projectId || null });
                setTitle("");
                setSelected(d.artifact.id);
              });
            }}
          >
            <Field label={t("creative.artifacts.name")}>
              <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            {made.length > 1 && (
              <Field label={t("creative.artifacts.kind")}>
                <Select value={kind} onChange={(e) => setKind(e.target.value as CreativeArtifactKind)}>
                  {made.map((k) => (
                    <option key={k} value={k}>
                      {t(`creative.artifacts.kinds.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {projects.some((p) => !p.archived) && (
              <Field label={t("creative.artifacts.project")}>
                <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  <option value="">{t("creative.artifacts.noProject")}</option>
                  {projects
                    .filter((p) => !p.archived)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                </Select>
              </Field>
            )}
            <Button disabled={busy || !title.trim()}>{t("creative.artifacts.create")}</Button>
          </form>
        </Card>
      )}
    </>
  );
}

/** The list of the space's work, by kind and name. */
export function ArtifactList({ v }: { v: View }) {
  const { drafts, items, listHidden, selected, busy, archived, projectTitle, t, choose } = v;
  return (
    <>
      <Card className={`min-w-0 space-y-2 ${listHidden ? "hidden" : ""}`}>
        {!items.some((a) => archived || !a.archived) && (
          <p className="text-sm text-slate-500">{t("creative.artifacts.empty")}</p>
        )}
        {items
          .filter((a) => archived || !a.archived)
          .map((a) => (
            <button
              type="button"
              key={a.id}
              disabled={busy}
              aria-pressed={a.id === selected}
              draggable={drafts}
              onDragStart={
                drafts
                  ? (e) => {
                      e.dataTransfer.setData(DRAFT_DRAG, a.id);
                      e.dataTransfer.effectAllowed = "copy";
                    }
                  : undefined
              }
              title={drafts ? t("creative.artifacts.dragHint") : undefined}
              className={`w-full rounded-xl border p-3 text-left ${a.id === selected ? "border-brand-500 bg-brand-50 dark:bg-slate-800" : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-800"}`}
              onClick={() => choose(a.id)}
            >
              <span className="block break-words font-medium">{a.title}</span>
              <span className="mt-1 block text-xs text-slate-500">
                {t(`creative.artifacts.kinds.${a.kind}`)} · {a.ownerName ?? t("creative.artifacts.formerMember")}
              </span>
              <span className="mt-2 flex flex-wrap gap-1">
                {a.mine && <Badge>{t("creative.artifacts.mine")}</Badge>}
                {a.projectId && <Badge>{projectTitle(a.projectId) ?? t("creative.artifacts.project")}</Badge>}
                {a.archived && <Badge>{t("creative.archived")}</Badge>}
              </span>
            </button>
          ))}
      </Card>
    </>
  );
}

/** The chosen work's kind, state and draft notes. */
export function ArtifactHeader({ v, data }: { v: View; data: NonNullable<View["data"]> }) {
  const { drafts, t } = v;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(data.artifact.editable ? "creative.artifacts.canEdit" : "creative.artifacts.readOnly")}</Badge>
        <Badge>
          {t(data.artifact.visibility === "space" ? "creative.artifacts.space" : "creative.artifacts.restricted")}
        </Badge>
        {data.artifact.archived && <Badge>{t("creative.archived")}</Badge>}
        {drafts && (
          <Button
            variant="secondary"
            className="ml-auto px-3 py-1 text-xs"
            disabled={draftEmpty(data.artifact.kind, data.content, data.assets)}
            onClick={() => sendToCanvas(data.artifact.id)}
          >
            {t("creative.artifacts.toCanvas")}
          </Button>
        )}
      </div>
      {drafts && (
        <p className="text-xs text-slate-500">
          {t(`creative.artifacts.toCanvasHints.${data.artifact.kind}`)}
          {draftEmpty(data.artifact.kind, data.content, data.assets) ? " " + t("creative.artifacts.toCanvasEmpty") : ""}
        </p>
      )}
    </>
  );
}

/** The chosen work in its editor, by its kind. */
export function ArtifactEditor({ v, data }: { v: View; data: NonNullable<View["data"]> }) {
  const {
    token,
    space,
    setDirty,
    busy,
    textPending,
    setTextPending,
    editorEpoch,
    memberId,
    liveMeta,
    client,
    run,
    apply,
  } = v;
  return (
    <>
      {data.artifact.kind === "document" ? (
        <CreativeDocument
          key={data.artifact.id + ":" + memberId + ":" + editorEpoch}
          token={token}
          spaceId={space.id}
          artifactId={data.artifact.id}
          title={data.artifact.title}
          busy={busy || textPending}
          onDirty={setDirty}
          onPending={setTextPending}
          onMeta={liveMeta}
          onSaveTitle={(title) =>
            run(async () =>
              apply(
                await client.saveArtifact(space.id, data.artifact.id, {
                  revision: data.artifact.revision,
                  title,
                }),
              ),
            )
          }
        />
      ) : data.artifact.kind === "whiteboard" ? (
        <CreativeBoard
          key={data.artifact.id + ":" + memberId + ":" + editorEpoch}
          token={token}
          spaceId={space.id}
          artifactId={data.artifact.id}
          title={data.artifact.title}
          busy={busy || textPending}
          onDirty={setDirty}
          onPending={setTextPending}
          onMeta={liveMeta}
          onSaveTitle={(title) =>
            run(async () =>
              apply(
                await client.saveArtifact(space.id, data.artifact.id, {
                  revision: data.artifact.revision,
                  title,
                }),
              ),
            )
          }
        />
      ) : data.artifact.kind === "canvas" ? (
        <CreativeCanvasDoc
          key={data.artifact.id + ":" + memberId + ":" + editorEpoch}
          token={token}
          data={data}
          busy={busy || textPending}
          onDirty={setDirty}
          onPending={setTextPending}
          onMeta={liveMeta}
          onSaveTitle={(title) =>
            run(async () =>
              apply(
                await client.saveArtifact(space.id, data.artifact.id, {
                  revision: data.artifact.revision,
                  title,
                }),
              ),
            )
          }
        />
      ) : data.artifact.kind === "protocol" ? (
        <CreativeProtocol
          key={data.artifact.id + ":" + data.artifact.revision}
          token={token}
          spaceId={space.id}
          data={data}
          busy={busy}
          onDirty={setDirty}
          onUpload={(file) =>
            run(async () => apply(await client.uploadAsset(space.id, data.artifact.id, data.artifact.revision, file)))
          }
          onSave={(body) =>
            run(async () =>
              apply(
                await client.saveArtifact(space.id, data.artifact.id, {
                  revision: data.artifact.revision,
                  ...body,
                }),
              ),
            )
          }
        />
      ) : data.artifact.kind === "mermaid" ? (
        <CreativeMermaid
          key={data.artifact.id + ":" + data.artifact.revision}
          data={data}
          busy={busy}
          onDirty={setDirty}
          onSave={(body) =>
            run(async () =>
              apply(
                await client.saveArtifact(space.id, data.artifact.id, {
                  revision: data.artifact.revision,
                  ...body,
                }),
              ),
            )
          }
        />
      ) : (
        <DraftEditor
          key={data.artifact.id + ":" + data.artifact.revision}
          data={data}
          busy={busy}
          onDirty={setDirty}
          onSave={(body) =>
            run(async () =>
              apply(
                await client.saveArtifact(space.id, data.artifact.id, {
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
