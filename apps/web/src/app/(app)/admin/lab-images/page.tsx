"use client";

// Verwalten → Lab-Images: an organisation's own lab images, their versions, nodes, findings and security builds.

import { useCallback, useEffect, useState } from "react";
import { useAuth, can } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/api";
import type { LabRecipeFile, OrgLabImagesView } from "@/lib/api/lab";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { ImageFindings } from "./findings";
import { SecurityBuild } from "./security-build";

type View = Extract<OrgLabImagesView, { allowed: true }>;
type Image = View["images"][number];

/**
 * The organisation's own lab images (ADR 0493 K5): made from one of the platform's or from a Dockerfile
 * of their own, kept as versions, and chosen for the organisation's own lab nodes, which build them and
 * run them once their smoke test passed. Only where the platform allows it.
 */
export default function LabImagesPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<OrgLabImagesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const make = useDialog();
  const edit = useDialog<{ image: Image; from: number }>();
  const token = session?.token;
  const managesOrg = !!session && can(session.user, "manageOrg");

  const load = useCallback(() => {
    if (!token) return;
    api
      .orgLabImages(token)
      .view()
      .then(setData, (err) => setError(errorText(err)));
  }, [token, errorText]);
  useEffect(() => {
    if (managesOrg) load();
  }, [managesOrg, load]);
  const act = (fn: () => Promise<OrgLabImagesView>) => {
    setError(null);
    fn().then(setData, (err) => setError(errorText(err)));
  };

  if (!session) return null;
  if (!managesOrg) return <p className="text-sm text-slate-500">{t("admin.notForYourRoles")}</p>;
  const lab = token ? api.orgLabImages(token) : null;
  const editing = edit.value;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("lab.images.title")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">{t("lab.images.subtitle")}</p>
        </div>
        {data?.allowed && <Button onClick={() => make.show()}>{t("lab.images.new")}</Button>}
      </div>
      <ErrorText error={error} />
      {!data ? (
        !error && <p className="text-sm text-slate-500">{t("lab.images.loading")}</p>
      ) : !data.allowed ? (
        <Card>
          <p className="text-sm text-slate-600">{t("lab.images.off")}</p>
        </Card>
      ) : (
        <>
          {data.nodes.length === 0 && (
            <Card>
              <p className="text-sm text-slate-600">{t("lab.images.noNodes")}</p>
            </Card>
          )}
          {data.images.length === 0 ? (
            <p className="text-sm text-slate-500">{t("lab.images.none")}</p>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {data.images.map((i) => (
                <li key={i.id} className="space-y-3 px-4 py-3 text-sm">
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center gap-2 text-left"
                    aria-expanded={open === i.id}
                    onClick={() => setOpen(open === i.id ? null : i.id)}
                  >
                    <span className="font-medium">{i.title}</span>
                    <span className="text-slate-500">{i.key}</span>
                    {i.versions[0] && (
                      <span className="rounded bg-slate-100 px-1.5 text-xs dark:bg-slate-800">
                        v{i.versions[0].number}
                      </span>
                    )}
                    {i.archivedAt && <span className="text-xs text-slate-500">{t("lab.images.archived")}</span>}
                  </button>
                  {open === i.id && lab && (
                    <ImageDetail
                      image={i}
                      nodes={data.nodes}
                      onNewVersion={() => edit.show({ image: i, from: i.versions[0]?.number ?? 1 })}
                      choose={(node, v) => act(() => lab.choose(i.id, node, v))}
                      rebuild={(node) => act(() => lab.rebuild(i.id, node))}
                      archive={() => act(() => lab.archive(i.id, !i.archivedAt))}
                      securityBuild={() => act(() => lab.securityBuild(i.id))}
                      takeOn={(ids, v) =>
                        act(async () => {
                          // Each node as choosing the version for it does (ADR 0602: a click of its own).
                          let last: OrgLabImagesView | null = null;
                          for (const id of ids) last = await lab.choose(i.id, id, v);
                          return last ?? lab.view();
                        })
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {lab && (
            <NewImage
              key={make.open ? "open" : "closed"}
              dialog={make}
              platform={data.platform}
              onMade={(v) => {
                setData(v);
                setOpen(v.id);
              }}
              create={lab.create}
            />
          )}
          {lab && editing && (
            <NewVersion
              key={`${editing.image.id}-${editing.from}`}
              dialog={edit}
              load={() => lab.version(editing.image.id, editing.from)}
              save={(body) => lab.addVersion(editing.image.id, body).then(setData)}
            />
          )}
        </>
      )}
    </div>
  );
}

function ImageDetail({
  image: i,
  nodes,
  onNewVersion,
  choose,
  rebuild,
  archive,
  securityBuild,
  takeOn,
}: {
  image: Image;
  nodes: View["nodes"];
  onNewVersion: () => void;
  choose: (nodeId: string, version: number | null) => void;
  rebuild: (nodeId: string) => void;
  archive: () => void;
  securityBuild: () => void;
  takeOn: (nodeIds: string[], version: number) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {!i.archivedAt && (
          <Button variant="secondary" onClick={onNewVersion}>
            {t("lab.images.newVersion")}
          </Button>
        )}
        <Button variant="ghost" onClick={archive}>
          {i.archivedAt ? t("lab.images.unarchive") : t("lab.images.archive")}
        </Button>
      </div>
      <ul className="space-y-2">
        {nodes.map((n) => {
          const row = i.nodes.find((r) => r.nodeId === n.id);
          return (
            <li key={n.id} className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-32 font-medium">{n.name}</span>
                <Select
                  aria-label={t("lab.images.versionFor", { node: n.name })}
                  value={row?.wanted ?? ""}
                  disabled={!!i.archivedAt && !row?.wanted}
                  onChange={(e) => choose(n.id, e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">{t("lab.images.notOnNode")}</option>
                  {i.versions.map((v) => (
                    <option key={v.number} value={v.number}>
                      v{v.number}
                    </option>
                  ))}
                </Select>
                {row && <span className="text-xs text-slate-600">{t(`lab.images.states.${row.state}`)}</span>}
                {row?.outdated && <span className="text-xs text-amber-800">{t("lab.images.outdated")}</span>}
                {row && row.wanted !== null && row.state !== "building" && (
                  <Button variant="ghost" onClick={() => rebuild(n.id)}>
                    {t("lab.images.rebuild")}
                  </Button>
                )}
              </div>
              {row?.log && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-slate-600">{t("lab.images.log")}</summary>
                  <pre className="mt-1 max-h-64 overflow-auto rounded bg-slate-50 p-2 font-mono whitespace-pre-wrap dark:bg-slate-800">
                    {row.log}
                  </pre>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      <ImageFindings findings={i.findings} />
      <SecurityBuild
        image={i}
        nodeName={(id) => nodes.find((n) => n.id === id)?.name ?? id.slice(0, 8)}
        build={securityBuild}
        takeOn={takeOn}
      />
    </div>
  );
}

function NewImage({
  dialog,
  platform,
  onMade,
  create,
}: {
  dialog: { props: { open: boolean; onClose: () => void } };
  platform: View["platform"];
  onMade: (v: View & { id: string }) => void;
  create: ReturnType<typeof api.orgLabImages>["create"];
}) {
  const { t } = useI18n();
  const [source, setSource] = useState(platform[0]?.id ?? "");
  return (
    <FormDialog
      {...dialog.props}
      size="lg"
      title={t("lab.images.new")}
      intro={t("lab.images.newIntro")}
      submitLabel={t("lab.images.make")}
      onSubmit={async (f) => {
        const body = {
          key: String(f.get("key")),
          title: String(f.get("title")),
          ...(source
            ? { copyOf: source }
            : {
                recipe: {
                  files: [{ path: "Dockerfile", text: String(f.get("dockerfile")) }],
                  smoke: String(f.get("smoke") ?? "") || null,
                },
              }),
        };
        onMade((await create(body)) as View & { id: string });
      }}
    >
      <Field label={t("lab.images.key")} hint={t("lab.images.keyHint")}>
        <Input name="key" required pattern="[a-z0-9][a-z0-9\-]{0,39}" />
      </Field>
      <Field label={t("lab.images.name")}>
        <Input name="title" required maxLength={120} />
      </Field>
      <Field label={t("lab.images.source")}>
        <Select value={source} onChange={(e) => setSource(e.target.value)}>
          {platform.map((p) => (
            <option key={p.id} value={p.id}>
              {t("lab.images.copyOf", { key: p.title })}
            </option>
          ))}
          <option value="">{t("lab.images.ownDockerfile")}</option>
        </Select>
      </Field>
      {!source && (
        <>
          <Field label={t("lab.images.dockerfile")}>
            <Textarea name="dockerfile" rows={10} required className="font-mono text-xs" />
          </Field>
          <Field label={t("lab.images.smoke")} hint={t("lab.images.smokeHint")}>
            <Input name="smoke" maxLength={2000} className="font-mono text-xs" />
          </Field>
        </>
      )}
    </FormDialog>
  );
}

function NewVersion({
  dialog,
  load,
  save,
}: {
  dialog: { props: { open: boolean; onClose: () => void }; value: { image: Image; from: number } | null };
  load: () => Promise<{ files: LabRecipeFile[]; smoke: string | null }>;
  save: (body: { files: LabRecipeFile[]; smoke: string | null }) => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [files, setFiles] = useState<LabRecipeFile[] | null>(null);
  const [smoke, setSmoke] = useState("");
  useEffect(() => {
    let gone = false;
    load().then((v) => {
      if (gone) return;
      setFiles(v.files);
      setSmoke(v.smoke ?? "");
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening: the page gives each its own key.
  }, []);
  const set = (n: number, patch: Partial<{ path: string; text: string }>) =>
    setFiles((fs) => fs?.map((f, i) => (i === n ? ({ ...f, ...patch } as LabRecipeFile) : f)) ?? null);
  return (
    <FormDialog
      {...dialog.props}
      size="xl"
      title={t("lab.images.newVersion")}
      intro={t("lab.images.versionIntro", { v: dialog.value?.from ?? 1 })}
      submitLabel={t("lab.images.saveVersion")}
      submitDisabled={!files}
      onSubmit={async () => {
        if (files) await save({ files, smoke: smoke || null });
      }}
    >
      {!files && <p className="text-sm text-slate-500">{t("lab.images.loading")}</p>}
      {files?.map((f, n) => (
        <div key={n} className="space-y-1 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Input
              aria-label={t("lab.images.fileName")}
              value={f.path}
              onChange={(e) => set(n, { path: e.target.value })}
            />
            {f.path !== "Dockerfile" && (
              <Button variant="ghost" onClick={() => setFiles((fs) => fs?.filter((_, i) => i !== n) ?? null)}>
                {t("lab.images.removeFile")}
              </Button>
            )}
          </div>
          {"text" in f ? (
            <Textarea
              aria-label={f.path}
              rows={f.path === "Dockerfile" ? 12 : 5}
              className="font-mono text-xs"
              value={f.text}
              onChange={(e) => set(n, { text: e.target.value })}
            />
          ) : (
            <p className="text-xs text-slate-500">{t("lab.images.binaryKept")}</p>
          )}
        </div>
      ))}
      {files && (
        <Button variant="ghost" onClick={() => setFiles((fs) => [...(fs ?? []), { path: "", text: "" }])}>
          {t("lab.images.addFile")}
        </Button>
      )}
      <Field label={t("lab.images.smoke")} hint={t("lab.images.smokeHint")}>
        <Input
          value={smoke}
          maxLength={2000}
          className="font-mono text-xs"
          onChange={(e) => setSmoke(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
