"use client";

/** The HR connection panel's state: the form's fields, and the connection with its runs and actions (ADR 0039, 0060). */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  isSelfHostedHr,
  type HrConnectionView,
  type HrFileSettings,
  type HrRestSettings,
  type HrRunView,
  type HrSourceField,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { ApiRequestError } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { HR_NAMES } from "./hr-names";
import {
  credentialKeyOf,
  defaults,
  emptyFile,
  emptyRest,
  needsLoginOf,
  PEOPLE_CONNECTORS,
  saveBody,
  settingsOf,
  type Choice,
  type Settings,
} from "./connection-model";

/** The settings form's fields and what they mean for the chosen system. */
export function useHrForm() {
  const { t } = useI18n();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [kind, setKind] = useState<HrConnectionView["kind"]>("personio");
  const [baseUrl, setBaseUrl] = useState("");
  const [database, setDatabase] = useState("");
  const [file, setFile] = useState<HrFileSettings>(emptyFile);
  const [privateKey, setPrivateKey] = useState("");
  const [rest, setRest] = useState<HrRestSettings>(emptyRest);
  const [connectorId, setConnectorId] = useState<string | null>(null);
  const [connectorType, setConnectorType] = useState<string>(PEOPLE_CONNECTORS[0]);
  /** Shown once, right after the connector was made. */
  const [newToken, setNewToken] = useState<{ token: string; apiUrl: string } | null>(null);
  /** The SFTP server's key, shown for confirmation before it is trusted. */
  const [hostKey, setHostKey] = useState<{ fingerprint: string; changed: boolean } | null>(null);
  const [settings, setSettings] = useState<Settings>(defaults);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  const setF = (patch: Partial<HrFileSettings>) => setFile((f) => ({ ...f, ...patch }));
  const setR = (patch: Partial<HrRestSettings>) => setRest((r) => ({ ...r, ...patch }));
  const setPage = (patch: Partial<HrRestSettings["pagination"]>) =>
    setRest((r) => ({ ...r, pagination: { ...r.pagination, ...patch } }));
  const choice: Choice = kind === "file" && file.layout === "datev" ? "datev" : kind;
  const kindName = (k: Choice) =>
    k === "datev"
      ? t("admin.hr.datevKind")
      : k === "file"
        ? t("admin.hr.fileKind")
        : k === "rest"
          ? t("admin.hr.restKind")
          : k === "connector"
            ? t("admin.hr.connectorKind")
            : HR_NAMES[k];
  /** The stored connection's settings into the form. */
  const take = (c: HrConnectionView) => {
    setSettings(settingsOf(c));
    setKind(c.kind);
    setBaseUrl(c.baseUrl && isSelfHostedHr(c.kind) ? c.baseUrl : "");
    setDatabase(c.database ?? "");
    setFile(c.file ?? emptyFile);
    setRest(c.rest ?? emptyRest);
    setConnectorId(c.connector?.id ?? null);
  };
  return {
    clientId,
    setClientId,
    clientSecret,
    setClientSecret,
    kind,
    setKind,
    baseUrl,
    setBaseUrl,
    database,
    setDatabase,
    file,
    setFile,
    setF,
    privateKey,
    setPrivateKey,
    rest,
    setR,
    setPage,
    connectorId,
    setConnectorId,
    connectorType,
    setConnectorType,
    newToken,
    setNewToken,
    hostKey,
    setHostKey,
    settings,
    setSettings,
    set,
    choice,
    kindName,
    take,
    needsLogin: needsLoginOf(kind, rest, file),
    credentialKey: credentialKeyOf(kind, rest, file),
  };
}

export type HrForm = ReturnType<typeof useHrForm>;

/** The connection, its runs, the dialog and what the panel shows (busy, notice, error, the preview). */
function useHrState(token: string, f: HrForm) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [connection, setConnection] = useState<HrConnectionView | null | undefined>(undefined);
  const [runs, setRuns] = useState<HrRunView[]>([]);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [hookOpen, setHookOpen] = useState(false);
  /** Something typed in the settings window since it opened: closing asks first. */
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; revision: number; expires: number } | null>(null);
  const [sourceFields, setSourceFields] = useState<HrSourceField[]>([]);
  const { take } = f;

  const load = useCallback(() => {
    api.hr.get(token).then(
      (r) => {
        setConnection(r.connection);
        setRuns(r.runs);
        if (r.connection) take(r.connection);
      },
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- take only sets the form's state; a new function each render needs no new load
  }, [token, errorText]);
  useEffect(load, [load]);
  // Back from OrangeHRM's authorisation page; again once the language's texts are there.
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("hr");
    if (result === "authorized") setNotice(t("admin.hr.authorized"));
    if (result === "authorization_failed") setError(t("admin.hr.authorizationFailed"));
  }, [t]);
  return {
    token,
    connection,
    runs,
    editing,
    setEditing,
    open,
    setOpen,
    hookOpen,
    setHookOpen,
    touched,
    setTouched,
    busy,
    setBusy,
    notice,
    setNotice,
    error,
    setError,
    preview,
    setPreview,
    sourceFields,
    setSourceFields,
    load,
  };
}

type HrState = ReturnType<typeof useHrState>;

/** What the panel does: act (busy, notice, error, reload), save the settings, preview or run, read the source's fields. */
function useHrActions(f: HrForm, s: HrState) {
  const { t, maybe } = useI18n();
  const errorText = useErrorText();
  const { token, connection, preview, setBusy, setError, setNotice, setPreview, setSourceFields, setEditing, load } = s;
  async function act(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent | null, confirmedKey?: string) {
    e?.preventDefault();
    f.setHostKey(null);
    const fileSettings = confirmedKey ? { ...f.file, hostKey: confirmedKey } : f.file;
    void act(async () => {
      await api.hr.save(token, saveBody(f, fileSettings)).catch((err: unknown) => {
        // An SFTP server is trusted only after an administrator compared its key.
        if (
          err instanceof ApiRequestError &&
          (err.code === "hr_sftp_host_unconfirmed" || err.code === "hr_sftp_host_changed")
        ) {
          f.setHostKey({
            fingerprint: (err.details as { fingerprint: string }).fingerprint,
            changed: err.code === "hr_sftp_host_changed",
          });
        }
        throw err;
      });
      if (confirmedKey) f.setFile(fileSettings);
      f.setPrivateKey("");
      setPreview(null);
      setSourceFields([]);
      setEditing(false);
      f.setClientSecret("");
    }, t("admin.hr.saved"));
  }

  async function run(mode: "preview" | "run") {
    await act(async () => {
      const { run } =
        mode === "preview"
          ? await api.hr.preview(token)
          : await api.hr.run(token, !connection?.confirmedAt ? preview?.id : undefined);
      s.setOpen(run.id);
      if (mode === "preview")
        setPreview(
          run.status === "succeeded" && connection
            ? { id: run.id, revision: connection.revision, expires: Date.now() + 30 * 60_000 }
            : null,
        );
      if (run.status === "failed") {
        setPreview(null);
        setError(
          (run.errorCode ? maybe(`errors.${run.errorCode}`, { detail: run.error ?? "" }) : null) ??
            run.error ??
            t("admin.hr.failed"),
        );
      }
    });
  }

  async function loadFields() {
    setBusy(true);
    setError(null);
    try {
      setSourceFields((await api.hr.fields(token)).fields);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return { act, save, run, loadFields };
}

/** The connection, its runs, and what the panel does with them: load, act, save, preview and run. */
export function useHrConnection(token: string, f: HrForm) {
  const s = useHrState(token, f);
  return { ...s, ...useHrActions(f, s) };
}

export type HrConnection = ReturnType<typeof useHrConnection>;
