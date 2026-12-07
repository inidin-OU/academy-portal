"use client";

/** Step 1 of the HR settings: the system and how it is reached (address, file, REST, connector). */
import {
  datevSampleColumns,
  hrFileColumns,
  HrKind,
  isSelfHostedHr,
  type HrFileSettings,
  type HrRestSettings,
} from "@academy/contracts";
import { Badge, Button, Field, Input, Select } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { CopyLine, Explain } from "@/components/steps";
import { FormStep } from "./form-step";
import { ADDRESS_EXAMPLES, cp1252, PEOPLE_CONNECTORS, TRANSPORTS, type Choice } from "./connection-model";
import type { HrConnection, HrForm } from "./use-hr-connection";

/** The system, how to set it up there, and a self-hosted system's address. */
export function HrSystemFields({ f }: { f: HrForm }) {
  const { t } = useI18n();
  const { kind, setKind, baseUrl, setBaseUrl, database, setDatabase, setF, set, choice, kindName } = f;
  return (
    <>
      <FormStep n={1} title={t("admin.hr.steps.access")} />
      <Field label={t("admin.hr.system")}>
        <Select
          value={choice}
          onChange={(e) => {
            const next = e.target.value as Choice;
            if (next === "datev") {
              setKind("file");
              setF({ layout: "datev", encoding: "windows-1252", delimiter: ";" });
            } else {
              setKind(next);
              if (next === "file") setF({ layout: "standard" });
            }
            set("fieldMappings", {});
          }}
        >
          {HrKind.options
            .flatMap((k): Choice[] => (k === "file" ? ["file", "datev"] : [k]))
            .map((k) => (
              <option key={k} value={k}>
                {kindName(k)}
              </option>
            ))}
        </Select>
      </Field>
      <Explain text={t(`admin.hr.howTo.${choice}`)} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50" />
      {isSelfHostedHr(kind) && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t(
              kind === "workday"
                ? "admin.hr.workday.reportUrl"
                : kind === "successfactors"
                  ? "admin.hr.successfactors.apiServer"
                  : "admin.hr.baseUrl",
            )}
            hint={t(
              kind === "workday"
                ? "admin.hr.workday.reportUrlHint"
                : kind === "successfactors"
                  ? "admin.hr.successfactors.apiServerHint"
                  : "admin.hr.baseUrlHint",
            )}
          >
            <Input
              type="url"
              required
              placeholder={ADDRESS_EXAMPLES[kind] ?? ADDRESS_EXAMPLES.other}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </Field>
          {(kind === "odoo" || kind === "successfactors") && (
            <Field label={t(kind === "odoo" ? "admin.hr.database" : "admin.hr.successfactors.companyId")}>
              <Input required value={database} onChange={(e) => setDatabase(e.target.value)} />
            </Field>
          )}
        </div>
      )}
    </>
  );
}

/** A file export (HTTPS or SFTP): its transport, encoding, separator and place, and a sample. */
export function HrFileFields({ f }: { f: HrForm }) {
  const { t } = useI18n();
  const { kind, file, setF } = f;
  return (
    <>
      {kind === "file" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("admin.hr.file.transport")}>
              <Select
                value={file.transport}
                onChange={(e) => setF({ transport: e.target.value as HrFileSettings["transport"] })}
              >
                <option value="https">{TRANSPORTS.https}</option>
                <option value="sftp">{TRANSPORTS.sftp}</option>
              </Select>
            </Field>
            <Field label={t("admin.hr.file.encoding")}>
              <Select
                value={file.encoding}
                onChange={(e) => setF({ encoding: e.target.value as HrFileSettings["encoding"] })}
              >
                <option value="utf-8">UTF-8</option>
                <option value="windows-1252">Windows-1252</option>
              </Select>
            </Field>
            <Field label={t("admin.hr.file.delimiter")}>
              <Select
                value={file.delimiter}
                onChange={(e) => setF({ delimiter: e.target.value as HrFileSettings["delimiter"] })}
              >
                <option value="auto">{t("admin.hr.file.auto")}</option>
                <option value=",">,</option>
                <option value=";">;</option>
                <option value={"\t"}>{t("admin.hr.file.tab")}</option>
              </Select>
            </Field>
          </div>
          {file.transport === "https" ? (
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <Field label={t("admin.hr.file.url")}>
                <Input
                  type="url"
                  required
                  placeholder="https://example.com/export/people.csv"
                  value={file.url ?? ""}
                  onChange={(e) => setF({ url: e.target.value || null })}
                />
              </Field>
              <Field label={t("admin.hr.file.auth")}>
                <Select value={file.auth} onChange={(e) => setF({ auth: e.target.value as HrFileSettings["auth"] })}>
                  <option value="none">{t("admin.hr.file.authNone")}</option>
                  <option value="basic">{t("admin.hr.file.authBasic")}</option>
                  <option value="bearer">{t("admin.hr.file.authBearer")}</option>
                </Select>
              </Field>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[1fr_6rem_1fr]">
              <Field label={t("admin.hr.file.host")}>
                <Input
                  required
                  placeholder="sftp.example.com"
                  value={file.host ?? ""}
                  onChange={(e) => setF({ host: e.target.value.trim() || null, hostKey: null })}
                />
              </Field>
              <Field label={t("admin.hr.file.port")}>
                <Input
                  type="number"
                  min={1}
                  max={65535}
                  value={file.port}
                  onChange={(e) => setF({ port: Number(e.target.value) || 22, hostKey: null })}
                />
              </Field>
              <Field label={t("admin.hr.file.path")}>
                <Input
                  required
                  placeholder="/exports/people.csv"
                  value={file.path ?? ""}
                  onChange={(e) => setF({ path: e.target.value || null })}
                />
              </Field>
            </div>
          )}
          {file.transport === "sftp" && file.hostKey && (
            <p className="text-xs text-slate-500">{t("admin.hr.file.trusted", { fingerprint: file.hostKey })}</p>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              saveBlob(
                file.layout === "datev"
                  ? new Blob([cp1252(datevSampleColumns.join(";") + "\r\n")], { type: "text/csv;charset=windows-1252" })
                  : new Blob([hrFileColumns.join(",") + "\n"], { type: "text/csv;charset=utf-8" }),
                file.layout === "datev" ? "datev-personal.csv" : "people.csv",
              )
            }
          >
            {t("admin.hr.file.sample")}
          </Button>
        </div>
      )}
    </>
  );
}

/** A REST interface: address, sign-in, where the people and their ids are, and the pages. */
export function HrRestFields({ f }: { f: HrForm }) {
  const { t } = useI18n();
  const { kind, rest, setR, setPage } = f;
  return (
    <>
      {kind === "rest" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <Field label={t("admin.hr.rest.url")} hint={t("admin.hr.rest.urlHint")}>
              <Input
                type="url"
                required
                placeholder="https://hr.example.com/api/v1/employees"
                value={rest.url}
                onChange={(e) => setR({ url: e.target.value })}
              />
            </Field>
            <Field label={t("admin.hr.rest.auth")}>
              <Select value={rest.auth} onChange={(e) => setR({ auth: e.target.value as HrRestSettings["auth"] })}>
                {(["none", "header", "bearer", "basic", "oauth2"] as const).map((a) => (
                  <option key={a} value={a}>
                    {t(`admin.hr.rest.auths.${a}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {rest.auth === "header" && (
            <Field label={t("admin.hr.rest.headerName")}>
              <Input
                required
                placeholder="X-API-Key"
                value={rest.headerName ?? ""}
                onChange={(e) => setR({ headerName: e.target.value.trim() || null })}
              />
            </Field>
          )}
          {rest.auth === "oauth2" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("admin.hr.rest.tokenUrl")}>
                <Input
                  type="url"
                  required
                  value={rest.tokenUrl ?? ""}
                  onChange={(e) => setR({ tokenUrl: e.target.value || null })}
                />
              </Field>
              <Field label={t("admin.hr.rest.scope")}>
                <Input value={rest.scope ?? ""} onChange={(e) => setR({ scope: e.target.value || null })} />
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("admin.hr.rest.itemsPath")} hint={t("admin.hr.rest.itemsPathHint")}>
              <Input
                placeholder="data"
                value={rest.itemsPath ?? ""}
                onChange={(e) => setR({ itemsPath: e.target.value.trim() || null })}
              />
            </Field>
            <Field label={t("admin.hr.rest.idPath")}>
              <Input
                required
                placeholder="id"
                value={rest.idPath}
                onChange={(e) => setR({ idPath: e.target.value.trim() })}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("admin.hr.rest.pagination")}>
              <Select
                value={rest.pagination.mode}
                onChange={(e) => setPage({ mode: e.target.value as HrRestSettings["pagination"]["mode"] })}
              >
                {(["none", "page", "offset", "cursor", "next_url"] as const).map((m) => (
                  <option key={m} value={m}>
                    {t(`admin.hr.rest.modes.${m}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {rest.pagination.mode !== "none" && rest.pagination.mode !== "next_url" && (
              <Field label={t("admin.hr.rest.param")}>
                <Input
                  required
                  value={rest.pagination.param}
                  onChange={(e) => setPage({ param: e.target.value.trim() })}
                />
              </Field>
            )}
            {(rest.pagination.mode === "cursor" || rest.pagination.mode === "next_url") && (
              <Field
                label={t(rest.pagination.mode === "cursor" ? "admin.hr.rest.cursorPath" : "admin.hr.rest.nextPath")}
              >
                <Input
                  required
                  value={rest.pagination.nextPath ?? ""}
                  onChange={(e) => setPage({ nextPath: e.target.value.trim() || null })}
                />
              </Field>
            )}
            {rest.pagination.mode !== "none" && (
              <Field label={t("admin.hr.rest.size")} hint={t("admin.hr.rest.sizeHint")}>
                <div className="flex gap-2">
                  <Input
                    aria-label={t("admin.hr.rest.sizeParam")}
                    placeholder={t("admin.hr.rest.sizeParam")}
                    value={rest.pagination.sizeParam ?? ""}
                    onChange={(e) => setPage({ sizeParam: e.target.value.trim() || null })}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={1000}
                    className="w-24"
                    value={rest.pagination.size}
                    onChange={(e) => setPage({ size: Math.max(1, Math.min(1000, Number(e.target.value) || 100)) })}
                  />
                </div>
              </Field>
            )}
            {rest.pagination.mode === "page" && (
              <Field label={t("admin.hr.rest.start")}>
                <Select value={rest.pagination.start} onChange={(e) => setPage({ start: Number(e.target.value) })}>
                  <option value={1}>1</option>
                  <option value={0}>0</option>
                </Select>
              </Field>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** An HR source behind a connector (ADR 0063): made once, its token shown once. */
export function HrConnectorFields({ f, c }: { f: HrForm; c: HrConnection }) {
  const { t } = useI18n();
  const { kind, connectorId, setConnectorId, connectorType, setConnectorType, newToken, setNewToken } = f;
  const { token, connection, busy, act } = c;
  return (
    <>
      {kind === "connector" && (
        <div className="space-y-3 text-sm">
          {!connectorId ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label={t("admin.hr.connector.type")} hint={t("admin.hr.connector.typeHint")}>
                <Input
                  list="hr-people-connectors"
                  required
                  value={connectorType}
                  onChange={(e) => setConnectorType(e.target.value.trim())}
                />
              </Field>
              <datalist id="hr-people-connectors">
                {PEOPLE_CONNECTORS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <Button
                type="button"
                disabled={busy || !/^[a-z0-9][a-z0-9.-]{2,63}$/.test(connectorType)}
                onClick={() =>
                  void act(async () => {
                    const made = await api.hr.createConnector(token, {
                      name: t("admin.hr.connector.defaultName"),
                      type: connectorType,
                    });
                    setConnectorId(made.connector.id);
                    setNewToken({ token: made.token, apiUrl: made.apiUrl });
                  })
                }
              >
                {t("admin.hr.connector.create")}
              </Button>
            </div>
          ) : (
            <p>
              {t("admin.hr.connector.made", { type: connection?.connector?.type ?? connectorType })}
              {connection?.connector && (
                <>
                  {" "}
                  ·{" "}
                  <Badge tone={connection.connector.online ? "green" : "amber"}>
                    {t(connection.connector.online ? "admin.hr.connector.online" : "admin.hr.connector.offline")}
                  </Badge>
                </>
              )}
            </p>
          )}
          {newToken && (
            <div role="status" className="space-y-1 rounded-md border border-amber-300 p-3 dark:border-amber-700">
              <p>{t("admin.hr.connector.tokenOnce")}</p>
              <CopyLine value={`PORTAL_URL=${newToken.apiUrl}`} />
              <CopyLine value={`CONNECTOR_TOKEN=${newToken.token}`} />
              <p className="text-xs text-slate-500">{t("admin.hr.connector.start")}</p>
            </div>
          )}
        </div>
      )}
    </>
  );
}
