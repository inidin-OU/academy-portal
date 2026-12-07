import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { TestContext } from "./helpers.js";

/**
 * Knowledge documents without a connector run: a connector, a source and ready documents with
 * passages, written the way the intake writes them (sealed, with full-text vectors).
 */
export async function seedKnowledge(
  ctx: TestContext,
  tenantId: string,
  docs: {
    title: string;
    markdown: string;
    status?: string;
    docType?: string;
    trainingValue?: string;
    language?: string;
  }[],
): Promise<{ sourceId: string; documentIds: string[] }> {
  const sql = ctx.services.sql;
  await sql`update tenants set knowledge_sources = true where id = ${tenantId}`;
  const [connector] = await sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'Seed', 'customer', 'test.seed', ${randomBytes(16).toString("hex")}, 'ck_seed')
    returning id
  `;
  const [source] = await sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${connector!.id}, 'Handbook', '{}') returning id
  `;
  const documentIds: string[] = [];
  for (const [i, d] of docs.entries()) {
    const [doc] = await sql<{ id: string }[]>`
      insert into knowledge_documents (tenant_id, source_id, external_id, path, title, etag, link)
      values (${tenantId}, ${source!.id}, ${`doc-${i}`}, ${`/handbook/${d.title}`}, ${d.title}, '1', ${`https://files.example.com/${encodeURIComponent(d.title)}`})
      returning id
    `;
    await ctx.services.intake.storeMarkdown(tenantId, doc!.id, d.markdown, d.language ?? "en");
    await sql`
      update knowledge_documents set status = ${d.status ?? "ready"}, doc_type = ${d.docType ?? "policy"}, training_value = ${d.trainingValue ?? "high"},
        sensitivity = 'internal', personal_data = false, analysed_at = now()
      where id = ${doc!.id}
    `;
    documentIds.push(doc!.id);
  }
  return { sourceId: source!.id, documentIds };
}

/**
 * An OpenAI-compatible embeddings server: each text becomes a 64-dimensional bag of hashed words, so
 * texts sharing words are close. With `key`, requests without that key are refused.
 */
export function fakeEmbeddings(key: string | null = "emb-key-123") {
  const seen: { model: string; inputs: number }[] = [];
  const vector = (text: string) => {
    const v = Array.from({ length: 64 }, () => 0);
    for (const word of text.toLowerCase().match(/[a-zäöüß]{3,}/g) ?? []) {
      let h = 0;
      for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      v[h % 64]! += 1;
    }
    return v.every((x) => x === 0) ? v.map((_, i) => (i === 0 ? 1 : 0)) : v;
  };
  let server: Server;
  const start = () =>
    new Promise<string>((resolve) => {
      server = createServer((req, res) => {
        let body = "";
        req
          .on("data", (c: Buffer) => (body += c.toString()))
          .on("end", () => {
            if (req.url !== "/v1/embeddings") return res.writeHead(404).end();
            if (key && req.headers.authorization !== `Bearer ${key}`)
              return res.writeHead(401).end(JSON.stringify({ error: { message: "bad key" } }));
            const { model, input } = JSON.parse(body) as { model: string; input: string[] };
            seen.push({ model, inputs: input.length });
            res.writeHead(200, { "content-type": "application/json" }).end(
              JSON.stringify({
                model,
                data: input.map((t, index) => ({ index, embedding: vector(t) })),
                usage: { prompt_tokens: input.join(" ").length },
              }),
            );
          });
      });
      server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
    });
  return { start, seen, vector, close: () => server?.close() };
}
