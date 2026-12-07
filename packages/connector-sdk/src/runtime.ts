import { collect, sendFile } from "./content";
import WebSocket from "ws";
import {
  BrowseParams,
  CHANNEL_PING_MS,
  ConnectorError,
  FetchParams,
  PROTOCOL_VERSION,
  PeopleParams,
  PeopleUpload,
  QueryParams,
  TestParams,
  checkSettings,
  closeCodes,
  connectorErrors,
  connectorPaths,
  type ConnectorConfig,
  type ConnectorErrorCode,
  type ConnectorSource,
  DocumentMeta,
  type DocumentMetaInput,
  type KnownDocuments,
  type PortalMessage,
  type RunReport,
  type SettingValues,
  type UpsertResult,
} from "@academy/connector-protocol";
import type { Change, Connector, Log, SourceContext } from "./define";
import { LocalDocling, TEXT_TYPES, extensionOf } from "./docling";
import { PortalClient, PortalError, type Auth } from "./portal";

export interface RuntimeOptions {
  portalUrl: string;
  auth: Auth;
  /** Settings set where the connector runs (localSettings()). */
  local: Record<string, unknown>;
  /** A Docling next to the connector, to read files where they are. */
  docling?: { url: string; apiKey?: string | null } | null;
  hostname?: string | null;
  log?: Log;
  /** How often due sources are looked for. */
  tickMs?: number;
  /** Uploads at once. */
  concurrency?: number;
}

const consoleLog: Log = {
  info: (msg, extra) => console.log(msg, extra ?? ""),
  warn: (msg, extra) => console.warn(msg, extra ?? ""),
  error: (msg, extra) => console.error(msg, extra ?? ""),
};

/** Close codes after which reconnecting is pointless until the setup changes. */
const FINAL_CLOSES = new Set<number>([
  closeCodes.revoked,
  closeCodes.outdated,
  closeCodes.invalid,
  closeCodes.mismatch,
]);

/** Subscriptions are renewed this long before they run out. */
const RENEW_BEFORE_MS = 2 * 24 * 3600_000;
const RETRY_SUBSCRIBE_MS = 3600_000;

/**
 * Runs a connector against the portal: keeps the channel open (reconnecting with backoff), answers
 * the portal's requests, and syncs each source when due or asked to. Stateless: cursors and what
 * the portal holds live in the portal.
 */
export class ConnectorRuntime {
  private readonly portal: PortalClient;
  private readonly log: Log;
  private readonly docling: LocalDocling | null;
  private config: ConnectorConfig | null = null;
  private ws: WebSocket | null = null;
  private stopped = false;
  private finalClose: number | null = null;
  private backoff = 1000;
  private timers: NodeJS.Timeout[] = [];
  private readonly syncing = new Map<string, Promise<RunReport | null>>();
  private readonly states = new Map<string, { state: "idle" | "syncing" | "error"; message?: string }>();
  /** When each source's change subscription was last attempted (a failing source waits an hour). */
  private readonly subscribing = new Map<string, number>();

  constructor(
    private readonly connector: Connector,
    private readonly opts: RuntimeOptions,
  ) {
    this.portal = new PortalClient(opts.portalUrl, opts.auth);
    this.log = opts.log ?? consoleLog;
    this.docling = opts.docling ? new LocalDocling(opts.docling) : null;
  }

  /** The local settings the manifest asks for, as set or not. */
  private localStatus(): Record<string, boolean> {
    return Object.fromEntries(
      this.connector.manifest.settings
        .filter((f) => f.scope === "local")
        .map((f) => [f.key, this.opts.local[f.key] !== undefined]),
    );
  }

  async start(): Promise<void> {
    await this.refresh();
    this.connect();
    const tick = setInterval(() => void this.tick(), this.opts.tickMs ?? 30_000);
    this.timers.push(tick);
    void this.tick();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const t of this.timers) clearInterval(t);
    this.ws?.close(1000, "stopping");
    await Promise.allSettled(this.syncing.values());
  }

  /** The channel's state, for tests and the host. */
  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  get closedFor(): number | null {
    return this.finalClose;
  }

  async refresh(): Promise<ConnectorConfig> {
    this.config = await this.portal.json<ConnectorConfig>("GET", connectorPaths.config);
    return this.config;
  }

  // ── Channel ─────────────────────────────────────────────────────────────

  private connect() {
    if (this.stopped || this.finalClose) return;
    const ws = new WebSocket(this.portal.channelUrl(connectorPaths.channel), { headers: this.portal.headers() });
    this.ws = ws;
    let ping: NodeJS.Timeout | undefined;
    ws.on("open", () => {
      this.send({
        op: "hello",
        protocol: PROTOCOL_VERSION,
        manifest: this.connector.manifest,
        host: this.opts.hostname ?? null,
        local: this.localStatus(),
      });
      ping = setInterval(() => this.send({ op: "ping" }), CHANNEL_PING_MS);
    });
    ws.on("message", (raw) => void this.onMessage(JSON.parse(raw.toString()) as PortalMessage));
    ws.on("error", (err) => this.log.warn("channel error", { error: err.message }));
    ws.on("unexpected-response", (_req, res) => {
      this.log.error("the portal refused the channel", { status: res.statusCode });
      if (res.statusCode === 401 || res.statusCode === 403) this.finalClose = res.statusCode;
    });
    ws.on("close", (code, reason) => {
      clearInterval(ping);
      if (this.ws === ws) this.ws = null;
      if (FINAL_CLOSES.has(code)) {
        this.finalClose = code;
        this.log.error("the portal closed the channel for good", { code, reason: reason.toString() });
        return;
      }
      if (this.stopped || this.finalClose) return;
      const wait = this.backoff;
      this.backoff = Math.min(60_000, this.backoff * 2);
      const t = setTimeout(() => this.connect(), wait);
      this.timers.push(t);
    });
  }

  private send(msg: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private sendStatus() {
    this.send({ op: "status", sources: [...this.states.entries()].map(([id, s]) => ({ id, ...s })) });
  }

  private async onMessage(msg: PortalMessage) {
    if (msg.op === "welcome") {
      this.backoff = 1000;
      this.log.info("connected to the portal", { connector: msg.connectorId });
      this.sendStatus();
    } else if (msg.op === "notify") {
      try {
        await this.refresh();
        if (msg.event === "syncNow") void this.sync(msg.sourceId);
        else void this.tick();
      } catch (err) {
        this.log.warn("reading the configuration failed", { error: String(err) });
      }
    } else if (msg.op === "request") {
      try {
        const result = await this.answer(msg.method, msg.params);
        this.send({ op: "result", id: msg.id, ok: true, result });
      } catch (err) {
        const code: ConnectorErrorCode =
          err instanceof ConnectorError && connectorErrors.includes(err.code) ? err.code : "internal";
        this.send({
          op: "result",
          id: msg.id,
          ok: false,
          error: { code, message: (err instanceof Error ? err.message : String(err)).slice(0, 1000) },
        });
      }
    }
  }

  private connectorSettings(extra: Record<string, unknown> = {}): SettingValues {
    const merged = { ...this.config?.settings, ...extra, ...this.opts.local };
    const { values, problems } = checkSettings(this.connector.manifest.settings, merged, "all");
    const missing = problems.filter((p) => p.problem !== "unknown");
    if (missing.length)
      throw new ConnectorError(
        "settings_invalid",
        `settings missing or wrong: ${missing.map((p) => p.key).join(", ")}`,
      );
    return values;
  }

  private context(source: ConnectorSource): SourceContext {
    const { values, problems } = checkSettings(this.connector.manifest.sourceSettings, source.settings, "all");
    if (problems.some((p) => p.problem !== "unknown"))
      throw new ConnectorError(
        "settings_invalid",
        `source settings missing or wrong: ${problems.map((p) => p.key).join(", ")}`,
      );
    return { source, settings: this.connectorSettings(), sourceSettings: values, log: this.log };
  }

  private async answer(method: string, params: unknown): Promise<unknown> {
    if (method === "test") {
      const p = TestParams.parse(params);
      return this.connector.test(this.connectorSettings(p.settings));
    }
    if (method === "browse") {
      if (!this.connector.browse) throw new ConnectorError("not_supported", "this connector can't browse");
      const p = BrowseParams.parse(params);
      return this.connector.browse(this.connectorSettings(), p.sourceSettings, p.field, p.path);
    }
    if (method === "fetch") {
      const p = FetchParams.parse(params);
      const source =
        (this.config ?? (await this.refresh())).sources.find((s) => s.id === p.sourceId) ??
        (await this.refresh()).sources.find((s) => s.id === p.sourceId);
      if (!source) throw new ConnectorError("source_not_found", "no such source");
      const file = await this.connector.read(this.context(source), p.externalId);
      await this.portal.upload(
        connectorPaths.fetchResult(p.requestId),
        file.stream,
        file.mime ?? "application/octet-stream",
      );
      return { uploaded: true };
    }
    if (method === "query") {
      if (!this.connector.query)
        throw new ConnectorError("not_supported", "this connector can't search its source live");
      const p = QueryParams.parse(params);
      const source =
        (this.config ?? (await this.refresh())).sources.find((s) => s.id === p.sourceId) ??
        (await this.refresh()).sources.find((s) => s.id === p.sourceId);
      if (!source) throw new ConnectorError("source_not_found", "no such source");
      return { hits: (await this.connector.query(this.context(source), p.q, p.limit ?? 20)).slice(0, p.limit ?? 20) };
    }
    if (method === "people") {
      if (!this.connector.people || !this.connector.manifest.capabilities.people)
        throw new ConnectorError("not_supported", "this connector delivers no people");
      const p = PeopleParams.parse(params);
      const people = PeopleUpload.parse({
        people: await this.connector.people(this.connectorSettings(), this.log),
      }).people;
      await this.portal.upload(
        connectorPaths.peopleResult(p.requestId),
        Buffer.from(JSON.stringify({ people })),
        "application/json",
      );
      return { uploaded: true, count: people.length };
    }
    throw new ConnectorError("not_supported", `unknown request ${method}`);
  }

  // ── Syncing ─────────────────────────────────────────────────────────────

  private async tick() {
    if (this.stopped || !this.config) return;
    try {
      await this.refresh();
    } catch (err) {
      this.log.warn("reading the configuration failed", { error: String(err) });
      if (err instanceof PortalError && (err.status === 401 || err.status === 403)) return;
    }
    for (const source of this.config.sources) {
      if (source.paused || this.syncing.has(source.id)) continue;
      const due =
        source.syncRequested ||
        !source.lastSyncAt ||
        Date.parse(source.lastSyncAt) + source.syncEvery * 1000 <= Date.now();
      if (due) void this.sync(source.id);
      void this.keepSubscribed(source);
    }
  }

  /** Registers the source's change notifications, or renews them before they run out. */
  private async keepSubscribed(source: ConnectorSource): Promise<void> {
    const notify = source.notify;
    if (!notify || !this.connector.subscribe || !this.connector.manifest.capabilities.notifications) return;
    const current = notify.subscription;
    if (current && Date.parse(current.expiresAt) - Date.now() > RENEW_BEFORE_MS) return;
    const last = this.subscribing.get(source.id);
    if (last && Date.now() - last < RETRY_SUBSCRIBE_MS) return;
    this.subscribing.set(source.id, Date.now());
    try {
      const subscription = await this.connector.subscribe(this.context(source), {
        url: notify.url,
        clientState: notify.clientState,
        current,
      });
      await this.portal.json("PUT", connectorPaths.subscription(source.id), subscription);
      notify.subscription = subscription;
      this.subscribing.delete(source.id);
    } catch (err) {
      // Changes still arrive with the scheduled syncs.
      this.log.warn("change notifications could not be registered", { source: source.name, error: String(err) });
    }
  }

  /** Syncs one source now (a running sync is joined). */
  sync(sourceId: string): Promise<RunReport | null> {
    const running = this.syncing.get(sourceId);
    if (running) return running;
    const run = this.runSync(sourceId).finally(() => this.syncing.delete(sourceId));
    this.syncing.set(sourceId, run);
    return run;
  }

  private async runSync(sourceId: string): Promise<RunReport | null> {
    const source = (this.config ?? (await this.refresh())).sources.find((s) => s.id === sourceId);
    if (!source) return null;
    const startedAt = new Date().toISOString();
    const report: RunReport = {
      startedAt,
      finishedAt: startedAt,
      status: "ok",
      seen: 0,
      changed: 0,
      deleted: 0,
      failed: 0,
      errors: [],
    };
    const fail = (message: string, externalId?: string) => {
      report.failed++;
      if (report.errors.length < 50)
        report.errors.push({ ...(externalId ? { externalId } : {}), message: message.slice(0, 1000) });
    };
    this.states.set(sourceId, { state: "syncing" });
    this.sendStatus();
    try {
      const ctx = this.context(source);
      const limits = this.config!.limits;
      const delta = this.connector.manifest.capabilities.delta;
      const { cursor } = await this.portal.json<{ cursor: string | null }>("GET", connectorPaths.state(sourceId));
      // Without delta, what the portal holds and the source no longer has is deleted afterwards.
      const known = delta ? null : await this.known(sourceId);
      let batch: DocumentMeta[] = [];
      let deletions: string[] = [];
      const flush = async () => {
        if (batch.length) {
          const items = batch;
          batch = [];
          const result = await this.portal.json<UpsertResult>("POST", connectorPaths.documents(sourceId), {
            documents: items,
          });
          const wanted = new Set(result.needContent);
          report.changed += wanted.size;
          await this.pool(
            items.filter((i) => wanted.has(i.externalId)),
            (item) =>
              this.upload(ctx, item).catch((err) =>
                fail(err instanceof Error ? err.message : String(err), item.externalId),
              ),
          );
        }
        if (deletions.length) {
          const ids = deletions;
          deletions = [];
          for (let i = 0; i < ids.length; i += 1000) {
            report.deleted += (
              await this.portal.json<{ deleted: number }>("POST", connectorPaths.deleteDocuments(sourceId), {
                externalIds: ids.slice(i, i + 1000),
              })
            ).deleted;
          }
        }
      };
      const changes = this.connector.changes(ctx, cursor);
      let next: IteratorResult<Change, string | null>;
      while (!(next = await changes.next()).done) {
        const change = next.value;
        if (change.type === "delete") {
          deletions.push(change.externalId);
        } else {
          const parsed = DocumentMeta.safeParse(change.item satisfies DocumentMetaInput);
          if (!parsed.success) {
            fail(`not reported: ${parsed.error.issues[0]?.message ?? "invalid"}`, change.item.externalId);
            continue;
          }
          report.seen++;
          known?.delete(parsed.data.externalId);
          batch.push(parsed.data);
        }
        if (batch.length >= limits.batchSize || deletions.length >= 1000) await flush();
      }
      if (known) deletions.push(...known.keys());
      await flush();
      if (delta && next.value !== undefined)
        await this.portal.json("PUT", connectorPaths.state(sourceId), { cursor: next.value });
      report.status = report.failed ? "partial" : "ok";
      this.states.set(sourceId, { state: "idle" });
    } catch (err) {
      report.status = "failed";
      fail(err instanceof Error ? err.message : String(err));
      this.states.set(sourceId, {
        state: "error",
        message: err instanceof Error ? err.message.slice(0, 500) : String(err),
      });
      this.log.error("sync failed", { source: sourceId, error: String(err) });
    }
    report.finishedAt = new Date().toISOString();
    await this.portal
      .json("POST", connectorPaths.runs(sourceId), report)
      .catch((err) => this.log.warn("reporting the run failed", { error: String(err) }));
    source.syncRequested = false;
    source.lastSyncAt = report.finishedAt;
    this.sendStatus();
    return report;
  }

  private async known(sourceId: string): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    let after = "";
    for (;;) {
      const page = await this.portal.json<KnownDocuments>(
        "GET",
        `${connectorPaths.documents(sourceId)}?after=${encodeURIComponent(after)}`,
      );
      for (const d of page.documents) out.set(d.externalId, d.etag);
      if (!page.next) return out;
      after = page.next;
    }
  }

  private async pool<T>(items: T[], work: (item: T) => Promise<unknown>) {
    let i = 0;
    const lanes = Array.from({ length: Math.min(this.opts.concurrency ?? 3, items.length) }, async () => {
      while (i < items.length) await work(items[i++]!);
    });
    await Promise.all(lanes);
  }

  /**
   * Sends an item's content: what the connector prepares itself, else the text of a text file, the
   * Markdown of a local Docling, or, where the source allows files, the file for the portal to read.
   */
  private async upload(ctx: SourceContext, item: DocumentMeta): Promise<void> {
    const path = connectorPaths.content(ctx.source.id, item.externalId);
    if (this.connector.describe) {
      const content = await this.connector.describe(ctx, item);
      if (content) {
        await this.portal.json("PUT", path, content, 1);
        return;
      }
    }
    if (item.contentType !== "document") return;
    const limits = this.config!.limits;
    const file = await this.connector.read(ctx, item.externalId);
    const ext = extensionOf(file.name);
    try {
      const filesAllowed = ctx.source.contentPolicy === "files_allowed" && limits.fileTypes.includes(ext);
      // A large file goes as a file where the source allows it: the portal reads it in blocks (ADR 0475).
      const large = file.size != null && file.size > Math.min(limits.maxMarkdownBytes, 200 * 1024 * 1024);
      if (filesAllowed && (large || !TEXT_TYPES.includes(ext))) {
        await sendFile(
          this.portal,
          this.config!.limits,
          connectorPaths.content(ctx.source.id, item.externalId),
          connectorPaths.contentParts(ctx.source.id, item.externalId),
          { ...file, mime: file.mime ?? item.mime },
        );
      } else if (TEXT_TYPES.includes(ext)) {
        const text = (await collect(file.stream, limits.maxMarkdownBytes)).toString("utf8");
        await this.portal.json("PUT", path, { type: "document", version: 1, markdown: text }, 1);
      } else if (this.docling) {
        const markdown = await this.docling.toMarkdown(
          await collect(file.stream, Math.max(limits.maxFileBytes, 200 * 1024 * 1024)),
          file.name,
        );
        await this.portal.json("PUT", path, { type: "document", version: 1, markdown }, 1);
      } else {
        throw new ConnectorError(
          "file_type_unsupported",
          ctx.source.contentPolicy === "markdown_only"
            ? `.${ext || "?"} files need a document reader next to the connector (DOCLING_URL)`
            : `the portal doesn't read .${ext || "?"} files`,
        );
      }
    } finally {
      file.stream.destroy();
    }
  }
}
