// The unsubscribe link's routes (ADR 0297): end one promotional consent from an email, without signing in.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { textLocale, type Locale, type Role, type TextLocale } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { limit } from "../../auth/ratelimit.js";
import { audit } from "../../compliance/audit.js";
import { setConsent } from "../../compliance/consents.js";
import type { ObjectStore } from "../../storage/store.js";
import { unsubscribeLinkHolds, verifyUnsubscribeToken } from "../../mail/unsubscribe.js";
import type { UnsubscribeKeys } from "../../crypto/purpose-keys.js";

/**
 * Unsubscribing from a promotional email without signing in (ADR 0297): the only route of the
 * portal's API for people who aren't signed in that changes anything (ADR 0282 allows it as the
 * one exception, since the law wants unsubscribing to work without an account). It is as small as
 * it can be:
 * - the token (mail/unsubscribe.ts) names one membership, one kind of email and the consent the
 *   email went out under, signed by the server; a tampered, other or unknown token changes nothing;
 * - it does one thing: withdraws that consent (`unsubscribe_link`) and switches that email off; a
 *   consent given again after the one the link was for stays (ADR 0354);
 * - GET does it at once (a link scanner unsubscribing someone does no harm), POST is the one-click
 *   unsubscribing of RFC 8058 (List-Unsubscribe-Post); both are idempotent;
 * - no form, no fields, no data shown: a short page in the person's language; at most 30 a
 *   minute per address.
 */

const WORDS: Record<TextLocale, { title: string; done: string; again: string; invalid: string }> = {
  en: {
    title: "Unsubscribed",
    done: "You are unsubscribed: you will get no more of these emails.",
    again: "If you change your mind, you can agree again under My account → My data.",
    invalid: "This link is not valid. Signed in, you can turn these emails off under My account → My data.",
  },
  de: {
    title: "Abgemeldet",
    done: "Sie sind abgemeldet: Sie erhalten diese E-Mails nicht mehr.",
    again: "Wenn Sie es sich anders überlegen, können Sie unter „Mein Konto“ → „Meine Daten“ erneut zustimmen.",
    invalid:
      "Dieser Link ist nicht gültig. Angemeldet können Sie diese E-Mails unter „Mein Konto“ → „Meine Daten“ abschalten.",
  },
  fr: {
    title: "Désabonnement effectué",
    done: "Vous êtes désabonné : vous ne recevrez plus ces e-mails.",
    again: "Si vous changez d'avis, vous pouvez donner à nouveau votre accord dans Mon compte → Mes données.",
    invalid:
      "Ce lien n'est pas valide. Une fois connecté, vous pouvez désactiver ces e-mails dans Mon compte → Mes données.",
  },
  es: {
    title: "Baja confirmada",
    done: "Se ha dado de baja: ya no recibirá estos correos.",
    again: "Si cambia de opinión, puede volver a aceptarlos en Mi cuenta → Mis datos.",
    invalid: "Este enlace no es válido. Tras iniciar sesión, puede desactivar estos correos en Mi cuenta → Mis datos.",
  },
  it: {
    title: "Iscrizione annullata",
    done: "L'iscrizione è stata annullata: non riceverà più queste e-mail.",
    again: "Se cambia idea, può dare di nuovo il Suo consenso in Il mio account → I miei dati.",
    invalid:
      "Questo link non è valido. Dopo aver effettuato l'accesso, può disattivare queste e-mail in Il mio account → I miei dati.",
  },
  et: {
    title: "Loobutud",
    done: "Olete loobunud: te ei saa neid e-kirju enam.",
    again: "Kui mõtlete ümber, saate uuesti nõustuda menüüs „Minu konto“ → „Minu andmed“.",
    invalid:
      "See link ei kehti. Sisse logituna saate need e-kirjad välja lülitada menüüs „Minu konto“ → „Minu andmed“.",
  },
};

/** The language of the page: the person's, else the browser's first one we have. */
function languageOf(req: FastifyRequest, locale: Locale | null): TextLocale {
  if (locale) return textLocale(locale);
  const first = String(req.headers["accept-language"] ?? "")
    .split(",")[0]
    ?.trim()
    .slice(0, 2)
    .toLowerCase();
  return first && first in WORDS ? (first as TextLocale) : "en";
}

function page(reply: FastifyReply, status: number, lang: TextLocale, ok: boolean) {
  const w = WORDS[lang];
  const lines = ok ? [w.done, w.again] : [w.invalid];
  return reply
    .status(status)
    .header("content-type", "text/html; charset=utf-8")
    .header("cache-control", "no-store")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    .header("x-robots-tag", "noindex")
    .send(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${w.title}</title></head>
<body style="margin:0;background:#f8fafc;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a"><main style="max-width:480px;margin:64px auto;padding:0 20px">
<h1 style="font-size:22px">${ok ? w.title : "—"}</h1>${lines.map((l) => `<p style="line-height:1.5">${l}</p>`).join("")}</main></body></html>`);
}

/** The unsubscribe routes, verified with the unsubscribe keys (ADR 0619); the one route without a session. */
export async function unsubscribeRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; redis: Redis; store: ObjectStore; keys: UnsubscribeKeys },
) {
  const { sql, redis } = deps;

  async function unsubscribe(req: FastifyRequest, reply: FastifyReply) {
    await limit(redis, `unsubscribe:${req.ip}`, 30, 60);
    const { token } = req.params as { token: string };
    const named = verifyUnsubscribeToken(deps.keys, String(token ?? ""));
    if (!named) return page(reply, 404, languageOf(req, null), false);
    const [m] = await sql<{ tenantId: string; roles: Role[]; locale: Locale | null; erased: boolean }[]>`
      select tenant_id, roles, locale, erased_at is not null as erased from users where id = ${named.userId}`;
    // Gone or erased: nothing to switch off; the page says the same, so it tells nothing about whom.
    if (m && !m.erased) {
      const membership = { tenantId: m.tenantId, userId: named.userId, roles: m.roles };
      const holds = await withTenant(sql, { tenantId: m.tenantId }, (tx) => unsubscribeLinkHolds(sql, tx, named));
      if (holds) {
        await setConsent({ sql, store: deps.store }, membership, named.kind, false, {
          via: "account",
          ended: "unsubscribe_link",
        });
        await withTenant(sql, { tenantId: m.tenantId }, (tx) =>
          audit(tx, {
            tenantId: m.tenantId,
            actorId: named.userId,
            action: "person.unsubscribed",
            target: `user:${named.userId}`,
            details: { kind: named.kind },
          }),
        );
      }
    }
    return page(reply, 200, languageOf(req, m?.locale ?? null), true);
  }

  await app.register(async (scope) => {
    // RFC 8058's POST carries "List-Unsubscribe=One-Click" as a form; nothing in it is read.
    scope.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 1024 },
      (_req, _body, done) => done(null, {}),
    );
    scope.get("/v1/unsubscribe/:token", unsubscribe);
    scope.post("/v1/unsubscribe/:token", unsubscribe);
  });
}
