/** Microsoft Teams: the organisation's Teams app, its default channel, the knowledge bot and the tab Teams frames. */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { FastifyInstance } from "fastify";
import {
  SaveDeliveryDefaultRequest,
  SaveTeamsAppRequest,
  type DeliveryOverview,
  type TeamsAppView,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql } from "../../db/client.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Config } from "../../config.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { availableChannels } from "../../notify/deliver.js";
import { applicationIdUri, sendTeamsActivity, TEAMS_SCOPE } from "../../msteams/service.js";
import { TEAMS_PACKAGE_REVISION, teamsPackage } from "../../msteams/package.js";
import { teamsIconSource, teamsIcons } from "../../msteams/icons.js";
import { handleActivity, verifyActivityToken, type Activity } from "../../msteams/bot.js";
import { productName } from "../../operator/operator.js";

/** Where Teams shows tabs: its own clients, Outlook and Microsoft 365. */
const TEAMS_HOSTS =
  "teams.microsoft.com *.teams.microsoft.com *.teams.cloud.microsoft *.cloud.microsoft *.skype.com *.office.com outlook.office.com outlook.office365.com *.microsoft365.com";

/**
 * Microsoft Teams (ADR 0072): the organisation's Teams app made from its own Entra app, the tab
 * the app shows, the activity feed for notices, and the organisation's default channel.
 */
export async function msTeamsRoutes(
  app: FastifyInstance,
  { sql, keyring, config }: { sql: Sql; keyring: Keyring; config: Config },
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const webHost = new URL(config.webUrl).host;
  const deps = { sql, keyring, config };

  const view = async (tenantId: string): Promise<TeamsAppView> => {
    const icons = await teamsIconSource(sql, tenantId);
    return withTenant(sql, { tenantId }, async (tx) => {
      const connections = await tx<{ id: string; name: string; clientId: string }[]>`
        select id, name, client_id from sso_connections where provider = 'microsoft' order by created_at`;
      const [a] = await tx<
        {
          connectionId: string;
          appId: string;
          activity: boolean;
          bot: boolean;
          version: number;
          updatedAt: Date;
          packageHost: string | null;
          packageRevision: number;
          packageIcons: string;
        }[]
      >`
        select connection_id, app_id, activity, bot, version, updated_at, package_host, package_revision, package_icons from teams_apps`;
      const chosen = connections.find((c) => c.id === a?.connectionId);
      return {
        connections,
        setup: a
          ? {
              connectionId: a.connectionId,
              appId: a.appId,
              activity: a.activity,
              bot: a.bot,
              version: a.version,
              updatedAt: a.updatedAt.toISOString(),
              packageOutdated: a.packageHost !== null && a.packageHost !== webHost,
              // Older texts, or other icons than the operator's mascot gives now (ADR 0373).
              packageRevised:
                a.packageHost !== null && (a.packageRevision < TEAMS_PACKAGE_REVISION || a.packageIcons !== icons),
            }
          : null,
        applicationIdUri: chosen ? applicationIdUri(config.cell.apiUrl, chosen.clientId) : null,
        scope: chosen ? `${applicationIdUri(config.cell.apiUrl, chosen.clientId)}/${TEAMS_SCOPE}` : null,
        botEndpoint: `${config.cell.apiUrl.replace(/\/$/, "")}/v1/teams/bot/messages`,
      };
    });
  };

  const ctx: TeamsCtx = { sql, keyring, config, admins, webHost, deps, view };
  registerTeamsApp(app, ctx);
  registerDelivery(app, ctx);
  await registerBotAndTab(app, ctx);
}

/** What the Teams routes share, built once per registration: the guard, the web host and the app's view. */
interface TeamsCtx {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  webHost: string;
  deps: { sql: Sql; keyring: Keyring; config: Config };
  view: (tenantId: string) => Promise<TeamsAppView>;
}

/** The organisation's Teams app: its setup, its package, and a test notice to the activity feed. */
function registerTeamsApp(app: FastifyInstance, ctx: TeamsCtx) {
  const { sql, config, admins, webHost, deps, view } = ctx;
  app.get("/v1/admin/msteams", admins, async (req) => ({ teams: await view(req.user.tid) }));

  app.put("/v1/admin/msteams", admins, async (req) => {
    const body = parseBody(SaveTeamsAppRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [c] = await tx`select id from sso_connections where id = ${body.connectionId} and provider = 'microsoft'`;
      if (!c) throw notFound("Microsoft sign-in connection");
      await tx`insert into teams_apps (tenant_id, connection_id, activity, bot, updated_by) values (${req.user.tid}, ${body.connectionId}, ${body.activity}, ${body.bot}, ${req.user.sub})
        on conflict (tenant_id) do update set connection_id = excluded.connection_id, activity = excluded.activity, bot = excluded.bot, updated_by = excluded.updated_by,
          version = teams_apps.version + 1, updated_at = now()`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "msteams.saved",
        details: { connectionId: body.connectionId, activity: body.activity, bot: body.bot },
      });
    });
    return { teams: await view(req.user.tid) };
  });

  app.delete("/v1/admin/msteams", admins, async (req) => {
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`delete from teams_apps where tenant_id = ${req.user.tid}`;
      await tx`delete from teams_members where tenant_id = ${req.user.tid}`;
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "msteams.removed" });
    });
    return { ok: true };
  });

  /**
   * The app package to upload in the Teams admin centre (Manage apps → Upload new app). It names the
   * portal's web host in validDomains; made for another host or with older texts before
   * (TEAMS_PACKAGE_REVISION), it gets a new version, so Teams takes the upload as an update (ADR 0261).
   */
  app.get("/v1/admin/msteams/package", admins, async (req, reply) => {
    // The operator's mascot symbols when a set is live (ADR 0373); a new set is a new version too.
    const [{ icons, source }, product] = await Promise.all([teamsIcons(sql, req.user.tid), productName(sql)]);
    const p = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`update teams_apps set version = version + 1 where tenant_id = ${req.user.tid}
        and (package_host <> ${webHost} or package_revision < ${TEAMS_PACKAGE_REVISION} or package_icons <> ${source})`;
      await tx`update teams_apps set package_host = ${webHost}, package_revision = ${TEAMS_PACKAGE_REVISION}, package_icons = ${source} where tenant_id = ${req.user.tid}`;
      return (
        await tx<{ appId: string; version: number; clientId: string; organisation: string; bot: boolean }[]>`
        select a.app_id, a.version, a.bot, c.client_id, t.name as organisation from teams_apps a join sso_connections c on c.id = a.connection_id
        join tenants t on t.id = a.tenant_id where a.tenant_id = ${req.user.tid}`
      )[0];
    });
    if (!p) throw notFound("Teams app");
    const zip = teamsPackage({ ...p, product, apiUrl: config.cell.apiUrl, webUrl: config.webUrl, icons });
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", 'attachment; filename="academy-teams.zip"')
      .send(zip);
  });

  /** A notice to the administrator's own activity feed, to see that it arrives. */
  app.post("/v1/admin/msteams/test", admins, async (req) => {
    const sent = await sendTeamsActivity(deps, req.user.tid, req.user.sub, {
      title: await productName(sql),
      text: "✓",
      link: { url: `${config.webUrl}/home`, label: await productName(sql) },
    }).catch((err: Error) => {
      throw new HttpError(502, "integration_provider", `Microsoft Teams: ${err.message}`);
    });
    if (!sent)
      throw new HttpError(
        409,
        "teams_member_unknown",
        "Open the app in Teams once, and check that the activity feed is allowed.",
      );
    return { ok: true };
  });
}

/** The organisation's default channel for notices. */
function registerDelivery(app: FastifyInstance, ctx: TeamsCtx) {
  const { sql, admins } = ctx;
  // ── The organisation's default channel ──
  const delivery = (tenantId: string): Promise<DeliveryOverview> =>
    withTenant(sql, { tenantId }, async (tx) => {
      const [d] = await tx<
        { defaultChannel: DeliveryOverview["defaultChannel"] }[]
      >`select default_channel from delivery_settings where tenant_id = ${tenantId}`;
      return { defaultChannel: d?.defaultChannel ?? "email", available: await availableChannels(tx, tenantId) };
    });
  app.get("/v1/admin/delivery", admins, async (req) => ({ delivery: await delivery(req.user.tid) }));
  app.put("/v1/admin/delivery", admins, async (req) => {
    const body = parseBody(SaveDeliveryDefaultRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await availableChannels(tx, req.user.tid)).includes(body.defaultChannel))
        throw new HttpError(400, "delivery_unavailable", "This channel is not set up.");
      await tx`insert into delivery_settings (tenant_id, default_channel) values (${req.user.tid}, ${body.defaultChannel})
        on conflict (tenant_id) do update set default_channel = excluded.default_channel`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "delivery.default_changed",
        details: { channel: body.defaultChannel },
      });
    });
    return { delivery: await delivery(req.user.tid) };
  });
}

/** The knowledge bot's messages, Microsoft's Teams library and the tab Teams frames. */
async function registerBotAndTab(app: FastifyInstance, ctx: TeamsCtx) {
  const { sql, keyring, config } = ctx;
  // ── The knowledge bot (ADR 0090) ──
  /** The Bot Framework posts each chat message here; the answer goes back through its connector, after Teams has had its 202. */
  app.post("/v1/teams/bot/messages", { bodyLimit: 256 * 1024 }, async (req, reply) => {
    const activity = (req.body ?? {}) as Activity;
    const bot = await verifyActivityToken(sql, config, req.headers.authorization, activity.serviceUrl);
    if (!bot) return reply.status(401).send({ error: "unauthenticated", message: "invalid Bot Framework token" });
    void handleActivity(app, { sql, keyring, config, log: req.log }, bot, activity).catch((err) =>
      req.log.warn({ err }, "teams bot failed"),
    );
    return reply.status(202).send();
  });

  // ── The tab ──
  let library: Buffer | null = null;
  /** Microsoft's Teams library, served from here rather than a CDN. */
  app.get("/v1/teams/teams.js", async (_req, reply) => {
    library ??= await readFile(
      createRequire(import.meta.url).resolve("@microsoft/teams-js/dist/umd/MicrosoftTeams.min.js"),
    );
    return reply
      .header("content-type", "application/javascript; charset=utf-8")
      .header("cache-control", "public, max-age=86400")
      .send(library);
  });

  await app.register(async (tab) => {
    // Only this page may be framed, and only by Teams.
    tab.addHook("onSend", async (_req, reply, payload) => {
      reply.removeHeader("x-frame-options");
      return payload;
    });
    tab.get("/v1/teams/tab", async (req, reply) => {
      const nonce = randomBytes(16).toString("base64");
      return reply
        .header("content-type", "text/html; charset=utf-8")
        .header("cache-control", "no-store")
        .header(
          "content-security-policy",
          `default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; frame-ancestors ${TEAMS_HOSTS}; base-uri 'none'; form-action 'none'`,
        )
        .send(tabPage(nonce, config.webUrl, await productName(sql)));
    });
  });
}

const words = {
  en: {
    trainings: "My trainings",
    team: "My team",
    none: "No required trainings right now.",
    noTeam: "You lead no team in the academy.",
    open: "Open",
    due: "due",
    valid: "valid until",
    states: { done: "Done", open: "Open", overdue: "Overdue" },
    all: "Open the academy",
    loading: "Signing in …",
    consent: "Teams could not sign you in. Allow the app when asked, or ask your administrator.",
    failed:
      "You cannot be signed in here. Your organisation may not have set up the Teams app, or you are not a member yet.",
  },
  de: {
    trainings: "Meine Schulungen",
    team: "Mein Team",
    none: "Gerade keine Pflichtschulungen.",
    noTeam: "Sie führen in der Akademie kein Team.",
    open: "Öffnen",
    due: "fällig",
    valid: "gültig bis",
    states: { done: "Erledigt", open: "Offen", overdue: "Überfällig" },
    all: "Akademie öffnen",
    loading: "Anmeldung …",
    consent:
      "Teams konnte Sie nicht anmelden. Erlauben Sie die App, wenn Teams fragt, oder wenden Sie sich an Ihre Administration.",
    failed:
      "Sie können hier nicht angemeldet werden. Ihre Organisation hat die Teams-App vielleicht nicht eingerichtet, oder Sie sind noch kein Mitglied.",
  },
  fr: {
    trainings: "Mes formations",
    team: "Mon équipe",
    none: "Aucune formation obligatoire pour le moment.",
    noTeam: "Vous ne dirigez aucune équipe dans l’académie.",
    open: "Ouvrir",
    due: "échéance",
    valid: "valable jusqu’au",
    states: { done: "Terminé", open: "En cours", overdue: "En retard" },
    all: "Ouvrir l’académie",
    loading: "Connexion …",
    consent:
      "Teams n’a pas pu vous connecter. Autorisez l’application lorsqu’on vous le demande, ou contactez votre administration.",
    failed:
      "Vous ne pouvez pas être connecté ici. Votre organisation n’a peut-être pas configuré l’application Teams, ou vous n’êtes pas encore membre.",
  },
  es: {
    trainings: "Mis formaciones",
    team: "Mi equipo",
    none: "Ninguna formación obligatoria por ahora.",
    noTeam: "No dirige ningún equipo en la academia.",
    open: "Abrir",
    due: "vence",
    valid: "válido hasta",
    states: { done: "Hecho", open: "Pendiente", overdue: "Vencido" },
    all: "Abrir la academia",
    loading: "Iniciando sesión …",
    consent: "Teams no pudo iniciar su sesión. Permita la aplicación cuando se le pida o consulte a su administración.",
    failed:
      "No puede iniciar sesión aquí. Puede que su organización no haya configurado la aplicación de Teams o que aún no sea miembro.",
  },
  it: {
    trainings: "Le mie formazioni",
    team: "Il mio team",
    none: "Nessuna formazione obbligatoria al momento.",
    noTeam: "Non guida nessun team nell’accademia.",
    open: "Apri",
    due: "scadenza",
    valid: "valido fino al",
    states: { done: "Fatto", open: "Aperto", overdue: "Scaduto" },
    all: "Apri l’accademia",
    loading: "Accesso …",
    consent:
      "Teams non è riuscito ad autenticarLa. Consenta l’app quando richiesto o si rivolga alla Sua amministrazione.",
    failed:
      "Non può accedere qui. La Sua organizzazione forse non ha configurato l’app Teams, oppure non è ancora membro.",
  },
  et: {
    trainings: "Minu koolitused",
    team: "Minu meeskond",
    none: "Praegu pole kohustuslikke koolitusi.",
    noTeam: "Te ei juhi Academys ühtegi meeskonda.",
    open: "Ava",
    due: "tähtaeg",
    valid: "kehtib kuni",
    states: { done: "Lõpetatud", open: "Täitmata", overdue: "Tähtaeg ületatud" },
    all: "Ava Academy",
    loading: "Sisselogimine …",
    consent:
      "Teams ei saanud teid sisse logida. Lubage rakendus, kui seda küsitakse, või pöörduge oma administraatori poole.",
    failed:
      "Teid ei saa siin sisse logida. Võimalik, et teie organisatsioon pole Teamsi rakendust seadistanud või te pole veel selle liige.",
  },
};

/**
 * The tab: signs in with the Teams token, then lists the person's required trainings (or their
 * team's) with a button that opens the academy in the browser. Built with DOM text only.
 */
function tabPage(nonce: string, webUrl: string, product: string): string {
  const title = product.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const data = JSON.stringify({ words, webUrl }).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style nonce="${nonce}">body{font:14px/1.45 "Segoe UI",system-ui,sans-serif;margin:0;padding:16px;color:#242424;background:#fff}@media (prefers-color-scheme:dark){body{color:#fff;background:#1f1f1f}.row{border-color:#444!important}}
h1{font-size:18px;margin:0 0 12px}.row{display:flex;gap:12px;align-items:center;justify-content:space-between;border:1px solid #e1e1e1;border-radius:6px;padding:10px 12px;margin-bottom:8px}
.meta{font-size:12px;opacity:.75}.badge{font-size:12px;border-radius:10px;padding:1px 8px;background:#e8ebfa;color:#33378a}.overdue{background:#fde7e9;color:#a4262c}.done{background:#dff6dd;color:#0e700e}
button{font:inherit;border:0;border-radius:4px;padding:6px 12px;background:#5b5fc7;color:#fff;cursor:pointer}h2{font-size:15px;margin:16px 0 8px}</style></head>
<body><main id="app"></main><script src="/v1/teams/teams.js"></script><script nonce="${nonce}">
(function(){var D=${data};var app=document.getElementById("app");var w=D.words.en;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function say(x){app.replaceChildren(el("p",null,x))}
function open(path){var url=D.webUrl+path;try{microsoftTeams.app.openLink(url)}catch(e){window.open(url,"_blank","noopener")}}
function day(s,z){if(!s)return"";try{return new Date(s).toLocaleDateString(lang,z?{timeZone:z}:{})}catch(e){return new Date(s).toLocaleDateString(lang)}}
var lang="en";
function list(rows,into,z){if(!rows.length)return;rows.forEach(function(r){var row=el("div","row");var left=el("div");left.appendChild(el("div",null,r.course.title));
var meta=[];if(r.dueAt&&r.state!=="done")meta.push(w.due+" "+day(r.dueAt,z));if(r.validUntil)meta.push(w.valid+" "+day(r.validUntil,z));left.appendChild(el("div","meta",meta.join(" · ")));
var right=el("div");right.appendChild(el("span","badge "+r.state,w.states[r.state]||r.state));var b=el("button",null,w.open);b.onclick=function(){open("/courses/"+r.course.id)};right.appendChild(document.createTextNode(" "));right.appendChild(b);
row.appendChild(left);row.appendChild(right);into.appendChild(row)})}
microsoftTeams.app.initialize().then(function(){return microsoftTeams.app.getContext()}).then(function(ctx){
lang=((ctx.app&&ctx.app.locale)||"en").slice(0,2);w=D.words[lang]||D.words.en;say(w.loading);
var sub=ctx.page&&ctx.page.subPageId;var view=new URLSearchParams(location.search).get("view")==="team"?"team":"trainings";
return microsoftTeams.authentication.getAuthToken().then(function(t){return fetch("/v1/auth/teams/session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:t})})},function(){say(w.consent);throw null})
.then(function(r){if(!r.ok){say(w.failed);throw null}return r.json()})
.then(function(s){var auth={headers:{authorization:"Bearer "+s.token}};var page=el("div");var h=el("h1",null,view==="team"?w.team:w.trainings);page.appendChild(h);
var all=el("button",null,w.all);all.onclick=function(){open(sub&&sub.charAt(0)==="/"?sub:"/home")};
if(view==="team")return fetch("/v1/my-team",auth).then(function(r){return r.json()}).then(function(t){if(!t.enabled||!t.people.length)page.appendChild(el("p",null,w.noTeam));
t.people.forEach(function(p){page.appendChild(el("h2",null,p.name));list(p.trainings,page,p.timeZone)});page.appendChild(all);app.replaceChildren(page)});
return Promise.all([fetch("/v1/me/trainings",auth).then(function(r){return r.json()}),fetch("/v1/me/account",auth).then(function(r){return r.ok?r.json():null},function(){return null})]).then(function(x){var t=x[0],z=x[1]&&x[1].timeZone&&x[1].timeZone.chosen;if(!t.trainings.length)page.appendChild(el("p",null,w.none));list(t.trainings,page,z);page.appendChild(all);app.replaceChildren(page)})})
}).catch(function(e){if(e!==null)say(w.failed)})})();
</script></body></html>`;
}
