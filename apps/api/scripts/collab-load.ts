/**
 * Load test for collaborative editing (HLD §23, Phase 5 exit criterion: 50
 * concurrent editors). Run against running API nodes:
 *
 *   tsx scripts/collab-load.ts http://localhost:4000 http://localhost:4001
 *
 * Creates an organisation, a hub and a document, connects EDITORS clients
 * (spread over the given nodes, in worker threads so client work does not
 * slow the servers' measurements), has each make EDITS concurrent edits with
 * cursor updates, then checks every client converged and reports
 * remote-edit latency percentiles.
 */
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { randomBytes } from "node:crypto";
import { TestCollabClient } from "../test/collab-client.js";

const EDITORS = Number(process.env.EDITORS ?? 50);
const EDITS = Number(process.env.EDITS ?? 40);
const THREADS = Number(process.env.THREADS ?? 3);
const now = () => performance.timeOrigin + performance.now();

interface Job {
  docId: string;
  clients: { base: string; token: string; index: number }[];
  edits: number;
  total: number;
}

if (isMainThread) {
  const bases = process.argv.slice(2);
  if (!bases.length) bases.push("http://localhost:4000");
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await fetch(bases[0] + path, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json();
  };
  const slug = `load-${randomBytes(3).toString("hex")}`;
  // The organisation is made by the email's link (ADR 0422); a development API hands the token back.
  const asked = await api("POST", "/v1/tenants", {
    tenantName: "Load",
    tenantSlug: slug,
    ownerName: "Owner",
    ownerEmail: `owner@${slug}.test`,
  });
  const owner = await api("POST", "/v1/tenants/confirm", { token: asked.devConfirmToken });
  const hub = (await api("POST", "/v1/hubs", { name: "Load hub" }, owner.token)).hub;
  const doc = (await api("POST", `/v1/hubs/${hub.id}/docs`, { kind: "doc", title: "Load doc" }, owner.token)).doc;
  const tokens: string[] = [owner.token];
  for (let i = 1; i < EDITORS; i++) {
    const email = `e${i}@${slug}.test`;
    await api("POST", "/v1/users", { email, name: `Editor ${i}`, roles: ["student"] }, owner.token);
    await api("POST", `/v1/hubs/${hub.id}/members`, { email, role: "editor" }, owner.token);
    tokens.push((await api("POST", "/v1/auth/dev-login", { tenantSlug: slug, email })).token);
  }
  const all = tokens.map((token, index) => ({ base: bases[index % bases.length]!, token, index }));
  const workers = Array.from({ length: THREADS }, (_, t) => {
    const job: Job = {
      docId: doc.id,
      clients: all.filter((_, i) => i % THREADS === t),
      edits: EDITS,
      total: EDITORS * EDITS,
    };
    // Workers need the TypeScript loader registered before loading this file.
    const boot = `import("tsx/esm/api").then((m) => { m.register(); return import(${JSON.stringify(import.meta.url)}); })`;
    return new Worker(boot, { eval: true, workerData: job });
  });
  const results = await Promise.all(
    workers.map(
      (w) =>
        new Promise<{ latencies: number[]; texts: string[]; elapsed: number }>((resolve, reject) => {
          w.on("message", (m) => (m.type === "ready" ? undefined : resolve(m)));
          w.on("error", reject);
        }),
    ),
  );
  const texts = results.flatMap((r) => r.texts);
  const converged = texts.every((t) => t === texts[0]);
  const latencies = results.flatMap((r) => r.latencies).sort((x, y) => x - y);
  const p = (q: number) => latencies[Math.min(latencies.length - 1, Math.floor(q * latencies.length))]!.toFixed(1);
  console.log(
    JSON.stringify(
      {
        editors: EDITORS,
        editsPerEditor: EDITS,
        nodes: bases.length,
        converged,
        deliveries: latencies.length,
        elapsedMs: Math.round(Math.max(...results.map((r) => r.elapsed))),
        latencyMs: { p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) },
      },
      null,
      2,
    ),
  );
  for (const w of workers) await w.terminate();
  process.exit(converged ? 0 : 1);
} else {
  const job = workerData as Job;
  const latencies: number[] = [];
  const clients = job.clients.map((c) => ({ ...c, client: new TestCollabClient(c.base, job.docId, c.token) }));
  await Promise.all(clients.map((c) => c.client.whenSynced()));
  for (const { client } of clients) {
    client.text.observe((e) => {
      if (e.transaction.local) return;
      const t = now();
      for (const d of e.changes.delta) {
        if (typeof d.insert !== "string") continue;
        for (const m of d.insert.matchAll(/\[(\d+(?:\.\d+)?)\]/g)) latencies.push(t - Number(m[1]));
      }
    });
  }
  // Give every thread time to connect before editing starts.
  await new Promise((r) => setTimeout(r, 1000));
  const started = now();
  await Promise.all(
    clients.map(async ({ client, index }) => {
      for (let k = 0; k < job.edits; k++) {
        client.awareness.setLocalStateField("cursor", { k });
        client.text.insert(Math.random() < 0.5 ? 0 : client.text.length, `<${index}:${k}[${now().toFixed(1)}]>`);
        await new Promise((r) => setTimeout(r, 20 + Math.random() * 60));
      }
    }),
  );
  const count = (s: string) => s.match(/<\d+:\d+\[/g)?.length ?? 0;
  const deadline = Date.now() + 30_000;
  while (clients.some(({ client }) => count(client.text.toString()) < job.total) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
  }
  const elapsed = now() - started;
  parentPort!.postMessage({ latencies, texts: clients.map(({ client }) => client.text.toString()), elapsed });
}
