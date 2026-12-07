import { randomUUID } from "node:crypto";
import { AFTER_COMPLETION_MINUTES, guestDone } from "../compliance/lms-guest-erasure.js";
import { SignJWT } from "jose";
import { isEventType, type CloudEvent, type DomainEvent } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { ToolKeys } from "./keys.js";
import { outboundFetch } from "../integrations/http.js";

const AGS_SCORE = "https://purl.imsglobal.org/spec/lti-ags/scope/score";

interface Platform {
  id: string;
  clientId: string;
  authTokenUrl: string;
}

export interface Score {
  userId: string;
  scoreGiven: number;
  scoreMaximum: number;
  activityProgress: "Initialized" | "Started" | "InProgress" | "Submitted" | "Completed";
  gradingProgress: "FullyGraded" | "Pending" | "PendingManual" | "Failed" | "NotReady";
  timestamp: string;
}

/**
 * LTI Assignment and Grade Services client: OAuth 2 client-credentials with a
 * signed JWT assertion (RFC 7523), then score publication to a line item.
 */
export class AgsClient {
  private readonly tokens = new Map<string, { token: string; until: number }>();

  constructor(private readonly toolKeys: ToolKeys) {}

  private async token(p: Platform): Promise<string> {
    const cached = this.tokens.get(p.id);
    if (cached && cached.until > Date.now()) return cached.token;
    const { kid, key } = await this.toolKeys.signingKey();
    const assertion = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuer(p.clientId)
      .setSubject(p.clientId)
      .setAudience(p.authTokenUrl)
      .setIssuedAt()
      .setExpirationTime("5m")
      .setJti(randomUUID())
      .sign(key);
    const res = await outboundFetch(p.authTokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        client_assertion: assertion,
        scope: AGS_SCORE,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`LMS token endpoint refused (${res.status})`);
    const body = (await res.json()) as { access_token: string; expires_in?: number };
    // Renew a little early.
    this.tokens.set(p.id, {
      token: body.access_token,
      until: Date.now() + Math.max(30, (body.expires_in ?? 3600) - 60) * 1000,
    });
    return body.access_token;
  }

  async postScore(p: Platform, lineitemUrl: string, score: Score): Promise<void> {
    const url = new URL(lineitemUrl);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/scores`;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await outboundFetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/vnd.ims.lis.v1.score+json",
          authorization: `Bearer ${await this.token(p)}`,
        },
        body: JSON.stringify(score),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return;
      // An expired or revoked token: get a new one once.
      if (res.status === 401 && attempt === 0) {
        this.tokens.delete(p.id);
        continue;
      }
      throw new Error(`LMS rejected the score (${res.status})`);
    }
  }
}

/**
 * Stream handler for the `lti-grades` consumer group: when a learner who came
 * from an LMS completes something, their course progress goes back to the
 * LMS gradebook (0–100). Failures are retried by the stream (left pending).
 */
export function ltiGradesHandler(sql: Sql, ags: AgsClient) {
  return async (event: CloudEvent) => {
    if (!isEventType(event.type) || event.type !== "lo.completed") return;
    const { userId, courseId } = (event as DomainEvent<"lo.completed">).data;
    const tenantId = event.tenantid;
    const targets = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<
        {
          platformId: string;
          clientId: string;
          authTokenUrl: string;
          ltiSub: string;
          lineitemUrl: string;
          lastScore: number | null;
          progress: number;
        }[]
      >`
      select t.platform_id, p.client_id, p.auth_token_url, t.lti_sub, t.lineitem_url, t.last_score,
             -- Of what counts for the person (ADR 0559): main path and the ways that count at choices.
             (select coalesce(round(100.0 * done / nullif(total, 0)), 0) from course_counted_progress(t.course_id, t.user_id))::float8 as progress
      from lti_grade_targets t join lti_platforms p on p.id = t.platform_id
      where t.user_id = ${userId} and t.course_id = ${courseId}
    `,
    );
    for (const t of targets) {
      if (t.lastScore === t.progress) continue;
      const done = t.progress >= 100;
      await ags.postScore({ id: t.platformId, clientId: t.clientId, authTokenUrl: t.authTokenUrl }, t.lineitemUrl, {
        userId: t.ltiSub,
        scoreGiven: t.progress,
        scoreMaximum: 100,
        activityProgress: done ? "Completed" : "InProgress",
        gradingProgress: done ? "FullyGraded" : "Pending",
        timestamp: new Date().toISOString(),
      });
      await withTenant(sql, { tenantId }, async (tx) => {
        await tx`
          update lti_grade_targets set last_score = ${t.progress}, updated_at = now()
          where platform_id = ${t.platformId} and user_id = ${userId} and course_id = ${courseId}
        `;
        // The LMS has the result of the whole course: the guest goes a little later (ADR 0429).
        if (done) await guestDone(tx, userId, AFTER_COMPLETION_MINUTES);
      });
    }
  };
}
