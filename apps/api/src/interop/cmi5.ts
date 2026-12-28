// cmi5: launching an assignable unit with its token and the statements that say it moved on.
import { randomUUID } from "node:crypto";
import type { CourseDetail, CourseModule, LearningObjectType } from "@academy/contracts";
import { outboundFetch } from "../integrations/http.js";
import { unreadBody } from "../logging/ignored.js";

export const CMI5_CATEGORY = "https://w3id.org/xapi/cmi5/context/categories/cmi5";
export const MOVEON_CATEGORY = "https://w3id.org/xapi/cmi5/context/categories/moveon";
export const SESSION_EXT = "https://w3id.org/xapi/cmi5/context/extensions/sessionid";
const XAPI_VERSION = "1.0.3";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const lang = (tag: string, text: string) => `<${tag}><langstring lang="en-US">${esc(text)}</langstring></${tag}>`;

/** Graded items move on when passed; everything else when completed. */
export const moveOnFor = (type: LearningObjectType) => (type === "quiz" || type === "lab" ? "Passed" : "Completed");

/**
 * cmi5 course structure (cmi5.xml): the course, one block per module, one AU
 * per learning object. AUs stay hosted by Academy; the LMS launches them by
 * URL and Academy reports progress back to the LMS's LRS.
 *
 * Deep dives and the ways of choices (ADR 0559) follow the module they branch off as blocks of their own whose AUs
 * are "NotApplicable": cmi5 has no "k of n", so the LMS counts the main path only (decision A4); Academy itself
 * still counts the ways a choice needs.
 */
export function courseStructure(course: CourseDetail, opts: { apiUrl: string; packageId: string }): string {
  const iri = (kind: string, id: string) => `${opts.apiUrl}/cmi5/${kind}/${id}`;
  const au = (lo: CourseModule["learningObjects"][number], moveOn: string) =>
    `    <au id="${iri("au", lo.id)}" moveOn="${moveOn}" launchMethod="AnyWindow">
      ${lang("title", lo.title)}
      ${lang("description", `${lo.type} · ${lo.title}`)}
      <url>${esc(`${opts.apiUrl}/v1/cmi5/launch?pkg=${opts.packageId}&au=${lo.id}`)}</url>
    </au>`;
  const block = (id: string, title: string, description: string, aus: string[]) => `  <block id="${iri("block", id)}">
    ${lang("title", title)}
    ${lang("description", description)}
${aus.join("\n")}
  </block>`;
  const ways = (moduleId: string) =>
    (course.branchPoints ?? [])
      .filter((p) => p.anchor.moduleId === moduleId)
      .flatMap((p) =>
        p.ways
          .filter((w) => w.linked?.available !== false && w.learningObjects.length)
          .map((w) =>
            block(
              w.id,
              p.kind === "choice" ? `${p.title}: ${w.title}` : `Deep dive: ${w.title}`,
              `${w.teaser || w.title} (optional here; not needed to complete the course in this LMS)`,
              w.learningObjects.map((lo) => au(lo, "NotApplicable")),
            ),
          ),
      );
  const blocks = course.modules
    .flatMap((m) => [
      block(
        m.id,
        m.title,
        m.title,
        m.learningObjects.map((lo) => au(lo, moveOnFor(lo.type))),
      ),
      ...ways(m.id),
    ])
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
  <course id="${iri("course", course.id)}">
    ${lang("title", course.title)}
    ${lang("description", course.summary || course.title)}
  </course>
${blocks}
</courseStructure>
`;
}

export interface LaunchContext {
  endpoint: string;
  fetch: string;
  registration: string;
  activityId: string;
  actor: { objectType?: string; name?: string; account: { homePage: string; name: string } };
}

export interface LaunchData {
  launchMode: "Normal" | "Browse" | "Review";
  returnURL?: string;
  moveOn?: string;
}

const lrsUrl = (endpoint: string, path: string) => `${endpoint.endsWith("/") ? endpoint : `${endpoint}/`}${path}`;

/** The LMS side of a cmi5 session, as the AU talks to it. */
export class Cmi5Lms {
  /** Step 1 of an AU launch: trade the one-time fetch URL for an LRS auth token. */
  static async fetchToken(fetchUrl: string): Promise<string> {
    const res = await outboundFetch(fetchUrl, { method: "POST", signal: AbortSignal.timeout(10_000) });
    const body = (await res.json().catch(unreadBody("interop.cmi5", {}))) as {
      "auth-token"?: string;
      "error-code"?: string;
    };
    if (!res.ok || !body["auth-token"])
      throw new Error(`the LMS refused the auth token${body["error-code"] ? ` (${body["error-code"]})` : ""}`);
    return body["auth-token"];
  }

  constructor(
    private readonly endpoint: string,
    private readonly token: string,
  ) {}

  private headers() {
    return {
      authorization: `Basic ${this.token}`,
      "x-experience-api-version": XAPI_VERSION,
      "content-type": "application/json",
    };
  }

  /** Step 2: the LMS.LaunchData state document (launch mode, return URL, moveOn). */
  async launchData(ctx: Pick<LaunchContext, "activityId" | "actor" | "registration">): Promise<LaunchData> {
    const url = new URL(lrsUrl(this.endpoint, "activities/state"));
    url.searchParams.set("activityId", ctx.activityId);
    url.searchParams.set("agent", JSON.stringify(ctx.actor));
    url.searchParams.set("registration", ctx.registration);
    url.searchParams.set("stateId", "LMS.LaunchData");
    const res = await outboundFetch(url, { headers: this.headers(), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`the LMS did not provide LMS.LaunchData (${res.status})`);
    return (await res.json()) as LaunchData;
  }

  async send(statement: Record<string, unknown>): Promise<void> {
    const res = await outboundFetch(lrsUrl(this.endpoint, "statements"), {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(statement),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`the LMS rejected a statement (${res.status})`);
  }
}

const VERBS = {
  initialized: "http://adlnet.gov/expapi/verbs/initialized",
  completed: "http://adlnet.gov/expapi/verbs/completed",
  passed: "http://adlnet.gov/expapi/verbs/passed",
  terminated: "http://adlnet.gov/expapi/verbs/terminated",
} as const;

/** A cmi5 "defined" statement (cmi5 §9.3): category, registration and session id are mandatory. */
export function cmi5Statement(
  verb: keyof typeof VERBS,
  s: {
    actor: unknown;
    activityId: string;
    registration: string;
    sessionId: string;
    moveOn?: boolean;
    result?: Record<string, unknown>;
  },
): Record<string, unknown> {
  return {
    id: randomUUID(),
    actor: s.actor,
    verb: { id: VERBS[verb], display: { "en-US": verb } },
    object: { id: s.activityId, objectType: "Activity" },
    ...(s.result ? { result: s.result } : {}),
    context: {
      registration: s.registration,
      contextActivities: { category: [{ id: CMI5_CATEGORY }, ...(s.moveOn ? [{ id: MOVEON_CATEGORY }] : [])] },
      extensions: { [SESSION_EXT]: s.sessionId },
    },
    timestamp: new Date().toISOString(),
  };
}
