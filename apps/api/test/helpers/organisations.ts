// Organisations for the tests: signing one up through its email link, publishing its page, offering AI to its
// learners, approving a live provider, the test relay node, adding users and a draft course. Its own module
// because almost every test file starts with an organisation of its own.
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { AuthResponse, Role } from "@academy/contracts";
import { pgRelayStore, publicKeyOf } from "@academy/relay-protocol";
import type { Sql } from "../../src/db/client.js";
import type { MemoryMailer } from "../../src/mail/mailer.js";
import { bearer, servicesOf, uniqueSlug } from "./app.js";

/** Creates an organisation; its owner accepts the Terms for Organisations and the data processing agreement unless told not to (ADR 0260). */
export async function signup(
  app: FastifyInstance,
  slug = uniqueSlug(),
  { acceptTerms = true, audience = "external" }: { acceptTerms?: boolean; audience?: "internal" | "external" } = {},
): Promise<AuthResponse & { slug: string }> {
  const res = await app.inject({
    method: "POST",
    url: "/v1/tenants",
    payload: {
      tenantName: `Org ${slug}`,
      tenantSlug: slug,
      ownerName: "Owner",
      ownerEmail: `owner@${slug}.test`,
      acceptTerms,
      // Most tests sell or publish: an organisation with outside participants (ADR 0485).
      audience,
      staffInformed: audience === "internal",
    },
  });
  if (res.statusCode !== 202) throw new Error(`signup failed: ${res.statusCode} ${res.body}`);
  // The organisation is made by the link in the email (ADR 0422).
  const confirmed = await app.inject({
    method: "POST",
    url: "/v1/tenants/confirm",
    payload: { token: signupToken(app, `owner@${slug}.test`) },
  });
  if (confirmed.statusCode !== 201)
    throw new Error(`signup confirmation failed: ${confirmed.statusCode} ${confirmed.body}`);
  return { ...(confirmed.json() as AuthResponse), slug };
}

/**
 * Signs an organisation up with this payload and opens the link of its email (ADR 0422): the answer is
 * the confirmation's (201 with the session), or the sign-up's own when it was refused.
 */
export async function signupWith(
  app: FastifyInstance,
  payload: Record<string, unknown>,
  opts: { remoteAddress?: string; headers?: Record<string, string> } = {},
) {
  const res = await app.inject({
    method: "POST",
    url: "/v1/tenants",
    payload,
    ...(opts.remoteAddress ? { remoteAddress: opts.remoteAddress } : {}),
    ...(opts.headers ? { headers: opts.headers } : {}),
  });
  if (res.statusCode !== 202) return res;
  return app.inject({
    method: "POST",
    url: "/v1/tenants/confirm",
    payload: { token: signupToken(app, String(payload.ownerEmail).toLowerCase()) },
    ...(opts.headers ? { headers: opts.headers } : {}),
  });
}

/** The token of the last sign-up email to `email` (ADR 0422). */
export function signupToken(app: FastifyInstance, email: string): string {
  const mailer = servicesOf.get(app)?.mailer as MemoryMailer | undefined;
  const text = mailer?.last(email)?.text ?? "";
  const m = /\/signup\/confirm#token=([^\s"<]+)/.exec(text);
  if (!m) throw new Error(`no sign-up email to ${email}`);
  return decodeURIComponent(m[1]!);
}

/** Links for the organisation's own legal texts, enough to publish and sell (ADR 0250, 0485). */
export const LEGAL_TEXTS = {
  imprint: "https://example.org/imprint",
  privacy: "https://example.org/privacy",
  sales: "https://example.org/terms-of-sale",
  withdrawal: "https://example.org/withdrawal",
};

/** Puts the organisation's public page online (its catalog, course and trainer pages). */
export async function publishOrganisation(app: FastifyInstance, owner: AuthResponse) {
  const res = await app.inject({
    method: "PATCH",
    url: "/v1/admin/organisation",
    headers: bearer(owner.token),
    // A published page needs the organisation's own texts, all four once it sells (ADR 0485).
    payload: { published: true, legal: LEGAL_TEXTS },
  });
  if (res.statusCode !== 200) throw new Error(`publish failed: ${res.statusCode} ${res.body}`);
}

/** Turns on the AI learning companion for the organisation's students and mentees (new organisations start without it). */
export async function offerAiToLearners(app: FastifyInstance, owner: AuthResponse) {
  const res = await app.inject({
    method: "PUT",
    url: "/v1/admin/ai-for-learners",
    headers: bearer(owner.token),
    payload: { enabled: true },
  });
  if (res.statusCode !== 200) throw new Error(`offering AI failed: ${res.statusCode} ${res.body}`);
}

/** An entry approving a live provider (ADR 0311), as an organisation admin records it. */
export const LIVE_APPROVAL = {
  legalBasis: "Art. 6(1)(b) GDPR: the live conversation the person starts",
  dpaReference: "Provider's data processing addendum of 2026-10-01, filed in the contract folder",
  transferBasis: "adequacy",
  transferDetails: "The provider's US entity, certified under the EU-US Data Privacy Framework for this service",
  dataFlows:
    "Audio and transcript of the session, the browser's IP address; not kept after the session, not used for training",
} as const;

/** Records the organisation's approval of a live provider for a live mode (ADR 0311). */
export async function approveLive(app: FastifyInstance, owner: AuthResponse, provider: string, mode: string) {
  const res = await app.inject({
    method: "PUT",
    url: `/v1/admin/live-providers/${provider}/${mode}`,
    headers: bearer(owner.token),
    payload: LIVE_APPROVAL,
  });
  if (res.statusCode !== 200)
    throw new Error(`approving ${provider} for ${mode} failed: ${res.statusCode} ${res.body}`);
}

/**
 * The test relay node (ADR 0334): one node for every test file, with a fixed key, beating now. Live
 * sessions are offered only while a healthy node is there; tests open what the API sealed with its key
 * (the post-quantum hybrid, ADR 0610).
 */
export const TEST_RELAY_KEY =
  "v2.MC4CAQAwBQYDK2VuBCIEIDAuRc_pDqwtUIblddWIp2JosiqohBnoRm8MkvFAaddj.MFQCAQAwCwYJYIZIAWUDBAQCBEKAQKFQG7XMxtAtZDF2kdXv7YAfOmTHIDjXppVWbFGJHIpmg9Gjb7jY9Myzs3hnJoqWEQF-rdChMIHi3toGwF5RBhs";
/** Puts the test relay node (TEST_RELAY_KEY) into the relay store as beating now; returns its id. */
export async function relayNode(sql: Sql): Promise<string> {
  return pgRelayStore(sql).beat({
    name: "test",
    region: "eu-test",
    publicUrl: "wss://relay.academy.test",
    capacity: 10_000,
    publicKey: publicKeyOf(TEST_RELAY_KEY),
    version: "test",
    active: 0,
  });
}

/** Creates a user with these roles in the owner's tenant and logs them in. */
export async function addUser(
  app: FastifyInstance,
  owner: AuthResponse & { slug: string },
  role: Role | Role[],
  remoteAddress?: string,
) {
  const roles = Array.isArray(role) ? role : [role];
  const email = `${roles.join("-")}-${randomBytes(3).toString("hex")}@${owner.slug}.test`;
  const created = await app.inject({
    method: "POST",
    url: "/v1/users",
    headers: bearer(owner.token),
    payload: { email, name: `A ${roles.join(" ")}`, roles },
  });
  if (created.statusCode !== 201) throw new Error(`invite failed: ${created.statusCode} ${created.body}`);
  const login = await app.inject({
    method: "POST",
    url: "/v1/auth/dev-login",
    ...(remoteAddress ? { remoteAddress } : {}),
    payload: { tenantSlug: owner.slug, email },
  });
  if (login.statusCode !== 200) throw new Error(`organisation fixture login failed: ${login.statusCode} ${login.body}`);
  return login.json() as AuthResponse;
}

/** Instructor-created course with one module and one video, still in draft. */
export async function draftCourse(app: FastifyInstance, token: string, title = "Kubernetes Networking") {
  const course = (
    await app.inject({
      method: "POST",
      url: "/v1/courses",
      headers: bearer(token),
      payload: { title, summary: "Pods to Ingress" },
    })
  ).json().course;
  const module = (
    await app.inject({
      method: "POST",
      url: `/v1/courses/${course.id}/modules`,
      headers: bearer(token),
      payload: { title: "Services" },
    })
  ).json().module;
  const lo = (
    await app.inject({
      method: "POST",
      url: `/v1/modules/${module.id}/learning-objects`,
      headers: bearer(token),
      payload: { type: "video", title: "ClusterIP vs NodePort", durationSeconds: 300, skillTags: ["k8s.services"] },
    })
  ).json().learningObject;
  return { course, module, lo };
}
