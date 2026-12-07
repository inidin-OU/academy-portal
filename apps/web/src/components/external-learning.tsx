"use client";
/**
 * External learning content: an imported cmi5 / xAPI / H5P package, or an LTI 1.3 tool. The
 * editor attaches one to a learning object; administrators register tools. The player starts it for the learner.
 */
import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { useCallback, useEffect, useState } from "react";
import { can, type LearningTool, type LearningPlatformConfig, type LearningPackageLaunch } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
/** The editor's starting field values from the learning object's stored content. */
function startValues(content: Record<string, unknown>) {
  return {
    toolId: String(content.toolId ?? ""),
    targetUrl: String(content.targetUrl ?? ""),
    threshold: String(Number(content.passThreshold ?? 0.7) * 100),
    custom: JSON.stringify(content.custom ?? {}, null, 2),
    mode: content.kind === "lti" ? "lti" : "package",
    title: String(content.title ?? ""),
  };
}

/** The author's editor for an external learning object: import a package, or attach and manage an LTI tool. */
export function ExternalLearningEditor({
  learningObjectId,
  content,
}: {
  learningObjectId: string;
  content: Record<string, unknown>;
}) {
  const { session } = useAuth(),
    { t } = useI18n(),
    errorText = useErrorText();
  const [tools, setTools] = useState<LearningTool[]>([]),
    [platform, setPlatform] = useState<LearningPlatformConfig | null>(null);
  const start = startValues(content);
  const [toolId, setToolId] = useState(start.toolId),
    [targetUrl, setTargetUrl] = useState(start.targetUrl);
  const [threshold, setThreshold] = useState(start.threshold);
  const [custom, setCustom] = useState(start.custom);
  const [name, setName] = useState(""),
    [loginUrl, setLoginUrl] = useState(""),
    [redirects, setRedirects] = useState(""),
    [keys, setKeys] = useState('{"keys":[]}');
  const [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState(false),
    [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(start.mode);
  const [packageTitle, setPackageTitle] = useState(start.title),
    [aiPackage, setAiPackage] = useState(false);
  const selected = tools.find((x) => x.id === toolId);
  const token = session?.token;
  const refresh = useCallback(async () => {
    if (token) {
      const r = await api.learningTools(token);
      setTools(r.tools);
      setPlatform(r.platform);
    }
  }, [token]);
  useEffect(() => {
    void refresh().catch((e) => setError(errorText(e)));
  }, [refresh, errorText]);
  async function run(fn: () => Promise<unknown>) {
    setError(null);
    setNotice(false);
    setBusy(true);
    try {
      await fn();
      await refresh();
      setNotice(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <Field label={t("standards.format")}>
        <Select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="package">cmi5 / xAPI / H5P</option>
          <option value="lti">LTI 1.3</option>
        </Select>
      </Field>
      {mode === "package" ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-500">{t("standards.importHint")}</p>
          {packageTitle && <p>{packageTitle}</p>}
          <Field label={t("standards.importPackage")}>
            <input
              type="file"
              accept=".zip,.h5p"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file && session)
                  void run(async () => {
                    const r = await api.importLearningPackage(session.token, learningObjectId, file, aiPackage);
                    setPackageTitle(
                      r.package.aiCheckIncomplete
                        ? `${r.package.title} · ${t("common.aiUpload.notFullyChecked")}`
                        : r.package.title,
                    );
                  });
              }}
            />
            <AiUploadCheck
              checked={aiPackage}
              onChange={setAiPackage}
              disabled={busy}
              label={t("common.aiUpload.package")}
              className="mt-2"
            />
          </Field>
        </div>
      ) : (
        <>
          <p className="text-sm text-slate-500">{t("standards.intro")}</p>
          <Field label={t("standards.tool")}>
            <Select
              value={toolId}
              onChange={(e) => {
                setToolId(e.target.value);
                setTargetUrl("");
                setKeys(
                  JSON.stringify(tools.find((x) => x.id === e.target.value)?.publicKeys ?? { keys: [] }, null, 2),
                );
              }}
            >
              <option value="">—</option>
              {tools.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                  {x.enabled ? "" : " · " + t("standards.disabled")}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("standards.target")}>
            <Select value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)}>
              <option value="">—</option>
              {selected?.redirectUris.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("standards.threshold")}>
            <Input type="number" min="0" max="100" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          </Field>
          <details>
            <summary>{t("standards.custom")}</summary>
            <Textarea aria-label={t("standards.custom")} value={custom} onChange={(e) => setCustom(e.target.value)} />
          </details>
          <Button
            type="button"
            disabled={busy || !session || !selected?.enabled || !targetUrl}
            onClick={() =>
              void run(() =>
                api.attachLearningTool(session!.token, learningObjectId, {
                  toolId,
                  targetUrl,
                  passThreshold: Number(threshold) / 100,
                  custom: JSON.parse(custom),
                }),
              )
            }
          >
            {t("standards.save")}
          </Button>
          {session && can(session.user, "manageOrg") && (
            <details className="space-y-3">
              <summary>{t("standards.manage")}</summary>
              <p className="text-sm">{t("standards.registration")}</p>
              {platform && (
                <dl className="break-all text-xs">
                  {Object.entries(platform).map(([k, v]) => (
                    <div key={k}>
                      <dt className="font-semibold">{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                  {selected && (
                    <div>
                      <dt>Client ID / Deployment ID</dt>
                      <dd>{selected.id}</dd>
                    </div>
                  )}
                </dl>
              )}
              <Field label={t("standards.name")}>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label={t("standards.login")}>
                <Input type="url" value={loginUrl} onChange={(e) => setLoginUrl(e.target.value)} />
              </Field>
              <Field label={t("standards.redirects")}>
                <Textarea value={redirects} onChange={(e) => setRedirects(e.target.value)} />
              </Field>
              <Field label={t("standards.keys")}>
                <Textarea value={keys} onChange={(e) => setKeys(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={busy || !name || !loginUrl}
                  onClick={() =>
                    void run(async () => {
                      const r = await api.createLearningTool(session.token, {
                        name,
                        loginUrl,
                        redirectUris: redirects
                          .split(/\r?\n/)
                          .map((x) => x.trim())
                          .filter(Boolean),
                        publicKeys: JSON.parse(keys),
                      });
                      setToolId(r.tool.id);
                    })
                  }
                >
                  {t("standards.register")}
                </Button>
                {selected && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          api.updateLearningTool(session.token, selected.id, { enabled: !selected.enabled }),
                        )
                      }
                    >
                      {selected.enabled ? t("standards.disable") : t("standards.enable")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          api.updateLearningTool(session.token, selected.id, { publicKeys: JSON.parse(keys) }),
                        )
                      }
                    >
                      {t("standards.rotate")}
                    </Button>
                  </>
                )}
              </div>
            </details>
          )}
        </>
      )}
      {notice && (
        <p role="status" className="text-green-700">
          {t("standards.saved")}
        </p>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** The learner's view: start the package in a sandboxed frame, or prepare an LTI launch and open it. */
export function ExternalLearningPlayer({
  learningObjectId,
  content,
  onCompleted,
}: {
  learningObjectId: string;
  content: Record<string, unknown>;
  onCompleted: () => void;
}) {
  const { session } = useAuth(),
    { t } = useI18n(),
    errorText = useErrorText();
  const [url, setUrl] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [launch, setLaunch] = useState<LearningPackageLaunch | null>(null);
  const [unitId, setUnitId] = useState<string | undefined>();
  useEffect(() => {
    const refresh = () => onCompleted();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [onCompleted]);
  useEffect(() => {
    if (!launch) return;
    const timer = setInterval(onCompleted, 10000);
    return () => clearInterval(timer);
  }, [launch, onCompleted]);
  async function start() {
    if (!session) return;
    setError(null);
    setBusy(true);
    try {
      if (content.kind === "lti") setUrl((await api.launchLearningTool(session.token, learningObjectId)).url);
      else setLaunch(await api.launchLearningPackage(session.token, learningObjectId, unitId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (content.kind !== "lti")
    return (
      <div className="flex size-full flex-col gap-3 overflow-auto">
        <p className="text-sm">{t("standards.packageHint")}</p>
        {content.aiGenerated === true && (
          <p>
            <AiFileBadge ai label={t("common.aiUpload.holdsMedia")} />
          </p>
        )}
        {content.aiGenerated !== true && content.aiCheckIncomplete === true && (
          <p className="text-xs text-slate-600 dark:text-slate-400">{t("common.aiUpload.notFullyChecked")}</p>
        )}
        {launch && launch.units.length > 1 && (
          <Field label={t("standards.unit")}>
            <Select value={unitId ?? launch.unitId} onChange={(e) => setUnitId(e.target.value)}>
              {launch.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="flex gap-2">
          <Button type="button" disabled={busy} onClick={() => void start()}>
            {t("standards.startPackage")}
          </Button>
          <Button type="button" variant="secondary" onClick={onCompleted}>
            {t("standards.refresh")}
          </Button>
        </div>
        {launch && (
          <iframe
            key={launch.sessionId}
            src={launch.url}
            title={String(content.title ?? t("standards.importPackage"))}
            sandbox="allow-scripts allow-forms allow-popups allow-downloads"
            allow="fullscreen; autoplay"
            referrerPolicy="no-referrer"
            className="min-h-[65vh] w-full flex-1 rounded-xl border bg-white"
          />
        )}
        <ErrorText error={error} />
      </div>
    );
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <p>{t("standards.startHint")}</p>
      <Button type="button" disabled={busy} onClick={() => void start()}>
        {t("standards.prepare")}
      </Button>
      {url && (
        <a className="block font-semibold underline" href={url} target="_blank" rel="noopener noreferrer">
          {t("standards.open")}
        </a>
      )}
      <Button type="button" variant="secondary" onClick={onCompleted}>
        {t("standards.refresh")}
      </Button>
      <ErrorText error={error} />
    </div>
  );
}
