/**
 * The content host side of learning packages: a launched package's files and the H5P player page, served only to
 * signed-in people of the package's organisation (ADR 0337), and the player's own files for any signed-in person.
 */
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import type { Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql } from "../../db/client.js";
import { verifyMediaToken } from "../../media/tokens.js";
import { mayViewMedia } from "../../media/viewer.js";
import type { ObjectStore } from "../../storage/store.js";
import { fileKey } from "./runtime-shared.js";
import { packagePath } from "./packages.js";
const runtimeRoot = dirname(createRequire(import.meta.url).resolve("h5p-standalone"));
const mime: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  xml: "application/xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  webp: "image/webp",
  ico: "image/x-icon",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  vtt: "text/vtt",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  pdf: "application/pdf",
  wasm: "application/wasm",
};
/** Where a launch keeps the sign-in its key in the package path stands for (ADR 0337). */
export const launchKeyName = (key: string) =>
  "standards:content:" + createHash("sha256").update(key).digest("base64url");
const typeOf = (p: string) => mime[p.split(".").at(-1)?.toLowerCase() ?? ""] ?? "application/octet-stream";
/** The page that plays an H5P package with h5p-standalone, keeping its user state through the package LRS. */
export function h5pPage(packageUrl: string, runtimeUrl: string): string {
  const cfg = JSON.stringify({ packageUrl, runtimeUrl }).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><title>H5P</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="player"></div><p id="error" role="alert"></p>
<script src="${runtimeUrl}/main.bundle.js"></script><script>
(async()=>{
 // H5P's offline queue probes Web Storage even without a user. Keep it page-local in the opaque sandbox.
 for(const name of ["localStorage","sessionStorage"]){try{void window[name];}catch{
  const values=new Map();Object.defineProperty(window,name,{value:{get length(){return values.size;},key:i=>Array.from(values.keys())[i]??null,getItem:k=>values.get(String(k))??null,setItem:(k,v)=>values.set(String(k),String(v)),removeItem:k=>values.delete(String(k)),clear:()=>values.clear()}});
 }}
 const cfg=${cfg},q=new URLSearchParams(location.hash.slice(1));try{history.replaceState(null,"",location.pathname);}catch{/* the address keeps its fragment */}
 const endpoint=q.get("endpoint"),auth=q.get("auth"),registration=q.get("registration"),activityId=q.get("activityId"),actor=JSON.parse(q.get("actor")||"null");
 if(!endpoint||!auth||!registration||!activityId||!actor)throw Error("Launch this activity from Academy.");
 const headers={"Authorization":auth,"X-Experience-API-Version":"1.0.3","Content-Type":"application/json"};
 const stateUrl=new URL("activities/state",endpoint);
 for(const [k,v]of Object.entries({activityId,agent:JSON.stringify(actor),registration,stateId:"H5P.state"}))stateUrl.searchParams.set(k,v);
 let etag=null,previousState,chain=Promise.resolve(),stopped=false;
 const response=await fetch(stateUrl,{headers});if(response.ok){previousState=await response.text();etag=response.headers.get("etag");}else if(response.status!==404)throw Error("Could not restore progress ("+response.status+").");
 const id=q.get("sessionId");
 // The pinned core reads contentUserData[subContentId].state and only restores with saveFreq enabled.
 const options={id,embedType:"div",h5pJsonPath:cfg.packageUrl,frameJs:cfg.runtimeUrl+"/frame.bundle.js",frameCss:cfg.runtimeUrl+"/styles/h5p.css",xAPIObjectIRI:activityId,frame:true,fullScreen:true,export:false,embed:false,saveFreq:20,contentUserData:previousState?[{state:previousState}]:undefined};
 await new H5PStandalone.H5P(document.getElementById("player"),options);
 H5P.externalDispatcher.on("xAPI",event=>{
  const source=event.data&&event.data.statement;
  if(!source||!source.object||source.object.id!==activityId)return;
  const statement={id:crypto.randomUUID(),actor,verb:source.verb,object:source.object,result:source.result,context:{registration},timestamp:new Date().toISOString()};
  chain=chain.then(async()=>{const r=await fetch(new URL("statements",endpoint),{method:"POST",headers,body:JSON.stringify(statement)});if(!r.ok)throw Error("Could not save result ("+r.status+").");}).catch(showError);
 });
 function showError(e){document.getElementById("error").textContent=e.message||String(e);}
 async function save(){
  if(stopped)return;
  const core=window.H5P;
  const instance=core.instances&&core.instances[0];
  if(!instance||typeof instance.getCurrentState!=="function")return;
  const state=instance.getCurrentState();if(state===undefined)return;
  const body=JSON.stringify(state);
  const r=await fetch(stateUrl,{method:"PUT",headers:{...headers,...(etag?{"If-Match":etag}:{"If-None-Match":"*"})},body});
  if(!r.ok){if(r.status===403||r.status===409||r.status===412)stopped=true;throw Error("Could not save progress ("+r.status+").");}
  etag=r.headers.get("etag");
 }
 setInterval(()=>{chain=chain.then(save).catch(showError);},20000);
 window.addEventListener("pagehide",()=>{/* swallow-ok: the page is going away, nobody sees an error */void save().catch(()=>{});});
})().catch(e=>{document.getElementById("error").textContent=e.message||String(e);});
</script></body></html>`;
}
/** Registers the content host's routes: the H5P player's files and the files of a launched package. */
export async function packageContentRoutes(
  app: FastifyInstance,
  { sql, store, config, redis }: { sql: Sql; store: ObjectStore; config: Config; redis: Redis },
) {
  // Signed in only (ADR 0337): the launch's key in the path, valid while the sign-in that launched it is,
  // or the content host's media cookie (GET /scorm/media-session) for what the frame loads without fetch().
  async function signedInPackage(req: FastifyRequest, reply: FastifyReply) {
    const key = (req.params as { token?: string }).token?.split("~")[1];
    if (key && /^[\w-]{43}$/.test(key)) {
      const raw = await redis.get(launchKeyName(key));
      const claims = raw ? (JSON.parse(raw) as Claims) : null;
      if (claims && (await app.sessionStillValid(claims))) {
        req.mediaViewer = claims;
        return;
      }
    }
    return app.signedInMedia(req, reply);
  }
  const content = config.scorm.contentUrl ? new URL(config.scorm.contentUrl) : null;
  const onHost = (req: FastifyRequest) =>
    content && (req.headers.host ?? "").toLowerCase() === content.host.toLowerCase();
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.removeHeader("x-frame-options");
    reply.removeHeader("access-control-allow-credentials");
    reply.header("access-control-allow-origin", "*");
    if (!reply.hasHeader("content-security-policy"))
      reply.header(
        "content-security-policy",
        `sandbox allow-scripts allow-forms allow-popups allow-downloads; frame-ancestors ${new URL(config.webUrl).origin} ${content?.origin ?? "'none'"}; object-src 'none'; base-uri 'none'`,
      );
    reply.header("cache-control", "private, no-store");
    return payload;
  });
  async function runtimeFile(raw: string, reply: FastifyReply) {
    let path;
    try {
      path = packagePath(raw);
    } catch {
      return reply.code(404).send();
    }
    if (
      !/^(main\.bundle\.js|frame\.bundle\.js|main\.bundle\.js\.LICENSE\.txt|styles\/[\w./-]+|fonts\/[\w./-]+|images\/[\w./-]+)$/.test(
        path,
      )
    )
      return reply.code(404).send();
    try {
      return reply.type(typeOf(path)).send(await readFile(join(runtimeRoot, path)));
    } catch {
      return reply.code(404).send();
    }
  }
  // Signed in only (ADR 0337): the content host's media cookie, set by GET /scorm/media-session.
  app.get("/scorm/standards-runtime/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    if (!onHost(req)) return reply.code(404).send();
    return runtimeFile((req.params as { "*": string })["*"], reply);
  });
  app.get("/scorm/standards/:token/*", { preHandler: [signedInPackage] }, async (req, reply) => {
    if (!onHost(req)) return reply.code(404).send();
    const { token, "*": raw } = req.params as { token: string; "*": string };
    const c = verifyMediaToken(config.keys.media, token.split("~")[0]!, "learning_package");
    if (!c) return reply.code(403).send();
    // Only people of the package's organisation (ADR 0337), whether by the launch's key or the cookie.
    if (!(await mayViewMedia(sql, req.mediaViewer, c, "learning_package"))) return reply.code(403).send();
    const [pkg] = await withTenant(
      sql,
      { tenantId: c.t },
      (tx) => tx<{ kind: string; hostname: string | null }[]>`select p.manifest->>'kind' as kind,
    (select hostname from portal_domains where requested and status='ready' and valid_until>now()) as hostname from learning_packages p where p.id=${c.a}`,
    );
    if (!pkg) return reply.code(404).send();
    const portal = pkg.hostname && /^[a-z0-9.-]+$/.test(pkg.hostname) ? " https://" + pkg.hostname : "";
    reply.header(
      "content-security-policy",
      `sandbox allow-scripts allow-forms allow-popups allow-downloads; frame-ancestors ${new URL(config.webUrl).origin} ${content!.origin}${portal}; object-src 'none'; base-uri 'none'`,
    );
    if (raw === "__h5p" && pkg.kind === "h5p")
      return reply
        .type("text/html; charset=utf-8")
        .send(
          h5pPage(
            content!.origin + "/scorm/standards/" + token,
            content!.origin + "/scorm/standards/" + token + "/__runtime",
          ),
        );
    // The H5P player's own files, under the launch's path so they need its sign-in too.
    if (raw.startsWith("__runtime/") && pkg.kind === "h5p") return runtimeFile(raw.slice("__runtime/".length), reply);
    let path;
    try {
      path = packagePath(raw);
    } catch {
      return reply.code(404).send();
    }
    const stream = await store.get(fileKey(c.t, c.a, path));
    if (!stream) return reply.code(404).send();
    return reply.type(typeOf(path)).send(stream);
  });
}
