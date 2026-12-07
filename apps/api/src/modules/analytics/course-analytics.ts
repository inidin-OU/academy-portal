/**
 * One course's analytics for its trainers and the organisation's administrators: the funnel, item analysis, skill
 * gaps, video drop-off and the learners at risk, one step each.
 */
import {
  QuizContent,
  VideoContent,
  WATCH_BUCKET_MS,
  gradeQuestion,
  type CourseAnalytics,
  type CourseDetail,
  type QuizQuestion,
  type RiskFactor,
  type StaffEstimateState,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { can, type Claims } from "../../auth/plugin.js";
import * as catalog from "../catalog/repo.js";
import { branchAnalytics } from "./branches.js";
import { MASTERED } from "../../adaptive/bkt.js";
import { staffEstimateState } from "../job-profiles/staff-estimate.js";

const DAY_MS = 86_400_000;

type LearningObject = CourseDetail["modules"][number]["learningObjects"][number];
type ProgressRow = { userId: string; learningObjectId: string; status: string; updatedAt: Date };
type AttemptRow = {
  userId: string;
  learningObjectId: string;
  answers: Record<string, string[]>;
  score: string;
  passed: boolean;
  createdAt: Date;
};
type Learner = { id: string; name: string };
/** The course's learners with their own progress and quiz attempts; nobody else's rows. */
type Activity = { learners: Learner[]; ownProgress: ProgressRow[]; ownAttempts: AttemptRow[] };

/**
 * Likelihood that a learner finishes the course (HLD §9.4). A transparent
 * logistic score over four signals rather than a trained model: there is not
 * enough history per tenant to train on yet, and instructors need to see why.
 */
export function completionProbability(s: {
  progress: number;
  daysInactive: number;
  averageScore: number | null;
  recentFailures: number;
}): {
  probability: number;
  factors: string[];
  why: RiskFactor[];
} {
  const score = s.averageScore ?? 0.6;
  const z =
    -1 +
    4 * s.progress -
    0.25 * Math.min(s.daysInactive, 30) +
    1.5 * (score - 0.6) -
    0.3 * Math.min(s.recentFailures, 10);
  const factors: string[] = [];
  const why: RiskFactor[] = [];
  if (s.daysInactive >= 7) {
    factors.push(`Inactive for ${Math.floor(s.daysInactive)} days`);
    why.push({ code: "inactive", days: Math.floor(s.daysInactive) });
  }
  if (s.progress < 0.25) {
    factors.push("Less than a quarter of the course done");
    why.push({ code: "lowProgress" });
  }
  if (s.averageScore !== null && s.averageScore < 0.6) {
    factors.push(`Average quiz score ${Math.round(s.averageScore * 100)}%`);
    why.push({ code: "lowScore", score: s.averageScore });
  }
  if (s.recentFailures >= 2) {
    factors.push(`${s.recentFailures} failed attempts`);
    why.push({ code: "failures", count: s.recentFailures });
  }
  return { probability: 1 / (1 + Math.exp(-z)), factors, why };
}

/**
 * Each person's share of what counts for them in a course (ADR 0559): the main path and the ways that count at
 * its choices, never deep dives; 0 for someone with nothing that counts.
 */
async function countedShares(tx: Tx, courseId: string, people: { id: string }[]): Promise<Map<string, number>> {
  const userIds = people.map((p) => p.id);
  const rows = userIds.length
    ? await tx<{ userId: string; total: number; done: number }[]>`
        select u.id as user_id, t.total, t.done from unnest(${userIds}::uuid[]) u(id)
        cross join lateral course_counted_progress(${courseId}, u.id) t`
    : [];
  const shares = new Map(userIds.map((id) => [id, 0]));
  for (const r of rows) if (r.total) shares.set(r.userId, r.done / r.total);
  return shares;
}

/**
 * Trainers see the courses they teach: made by them, or assigned to a class they teach (as compliance and reports
 * do). Administrators see all (as the DPIA has it).
 */
async function seesCourse(tx: Tx, user: Claims, courseId: string): Promise<boolean> {
  if (can(user, "manageOrg") || can(user, "manageHr")) return true;
  const [teaches] = await tx`
    select 1 from courses where id = ${courseId} and created_by = ${user.sub}
    union all
    select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
    where a.course_id = ${courseId} and m.user_id = ${user.sub} and m.role = 'teacher'
    limit 1`;
  return !!teaches;
}

/** The progress and quiz attempts on the course's items, kept only for the people who count as its learners. */
async function courseActivity(tx: Tx, loIds: string[]): Promise<Activity> {
  const progress = await tx<ProgressRow[]>`
        select user_id, learning_object_id, status, updated_at from lo_progress where learning_object_id in ${tx(loIds)}
      `;
  const attempts = await tx<AttemptRow[]>`
        select user_id, learning_object_id, answers, score, passed, created_at from quiz_attempts
        where learning_object_id in ${tx(loIds)}
        order by created_at desc
        limit 20000
      `;
  // People who objected to profiling or restricted processing are not evaluated here at all, not
  // even in the counts: no forecast, no share of the course's figures (ADR 0293).
  const learnerIds = [...new Set([...progress.map((p) => p.userId), ...attempts.map((a) => a.userId)])];
  const learners = learnerIds.length
    ? await tx<
        Learner[]
      >`select id, name from users where id in ${tx(learnerIds)} and not (roles_can(roles, 'teach') or roles_can(roles, 'manageOrg'))
            and not person_profiling_off(id)`
    : [];
  const isLearner = new Set(learners.map((l) => l.id));
  const ownProgress = progress.filter((p) => isLearner.has(p.userId));
  const ownAttempts = attempts.filter((a) => isLearner.has(a.userId));
  return { learners, ownProgress, ownAttempts };
}

/** Funnel: how many learners started and finished each item, in course order. */
function funnelOf(los: LearningObject[], ownProgress: ProgressRow[]) {
  return los.map((lo) => {
    const rows = ownProgress.filter((p) => p.learningObjectId === lo.id);
    return {
      learningObjectId: lo.id,
      title: lo.title,
      type: lo.type,
      started: rows.length,
      completed: rows.filter((r) => r.status === "completed").length,
    };
  });
}

/** Every question of the course's quizzes and video checkpoints, keyed by item and question. */
function questionsOf(los: LearningObject[]): Map<string, { lo: string; q: QuizQuestion }> {
  const questions = new Map<string, { lo: string; q: QuizQuestion }>();
  for (const lo of los) {
    const quiz = lo.type === "quiz" ? QuizContent.safeParse(lo.content).data : undefined;
    for (const q of quiz?.questions ?? []) questions.set(`${lo.id}/${q.id}`, { lo: lo.id, q });
    const video = lo.type === "video" ? VideoContent.safeParse(lo.content).data : undefined;
    for (const c of video?.checkpoints ?? []) questions.set(`${lo.id}/${c.question.id}`, { lo: lo.id, q: c.question });
  }
  return questions;
}

/** Item analysis: per question, how often learners got it right; the hardest first. */
function itemAnalysis(los: LearningObject[], ownAttempts: AttemptRow[]) {
  const questions = questionsOf(los);
  const tally = new Map<string, { attempts: number; correct: number }>();
  for (const a of ownAttempts) {
    for (const [qid, optionIds] of Object.entries(a.answers ?? {})) {
      const key = `${a.learningObjectId}/${qid}`;
      const found = questions.get(key);
      if (!found) continue;
      const t = tally.get(key) ?? { attempts: 0, correct: 0 };
      t.attempts++;
      if (gradeQuestion(found.q, optionIds)) t.correct++;
      tally.set(key, t);
    }
  }
  return [...tally.entries()]
    .map(([key, t]) => {
      const { lo, q } = questions.get(key)!;
      return {
        learningObjectId: lo,
        questionId: q.id,
        prompt: q.prompt,
        attempts: t.attempts,
        correctRate: t.correct / t.attempts,
      };
    })
    .sort((a, b) => a.correctRate - b.correctRate);
}

/**
 * Skill gaps: mastery of the course's skills across its learners; only while the organisation
 * shows the learning estimate to staff (ADR 0328).
 */
async function skillGaps(tx: Tx, los: LearningObject[], learners: Learner[], skillEstimates: StaffEstimateState) {
  const keys = [...new Set(los.flatMap((lo) => lo.skillTags))];
  return skillEstimates === "shown" && keys.length && learners.length
    ? await tx<{ key: string; name: string; learners: number; averageMastery: number; masteredShare: number }[]>`
            select s.key, s.name, count(m.user_id)::int as learners,
                   coalesce(avg(m.staff_p_mastery), 0)::float8 as average_mastery,
                   coalesce(avg((m.staff_p_mastery >= ${MASTERED})::int), 0)::float8 as mastered_share
            from skills s
            -- What staff see leaves out evidence from AI-written practice (ADR 0272).
            left join mastery m on m.skill_id = s.id and m.staff_evidence_count > 0 and m.user_id in ${tx(learners.map((l) => l.id))}
            where s.key in ${tx(keys)}
            group by s.key, s.name
            order by average_mastery
          `
    : [];
}

/** Video drop-off: distinct viewers per 5-second bucket. */
async function videoDropOff(tx: Tx, los: LearningObject[], learners: Learner[]) {
  const videoLos = los.filter((lo) => lo.type === "video");
  const watch =
    videoLos.length && learners.length
      ? await tx<{ learningObjectId: string; bucket: number; viewers: number }[]>`
            select learning_object_id, b as bucket, count(distinct user_id)::int as viewers
            from video_watch, unnest(buckets) as b
            where learning_object_id in ${tx(videoLos.map((lo) => lo.id))} and user_id in ${tx(learners.map((l) => l.id))}
            group by learning_object_id, b
            order by learning_object_id, b
          `
      : [];
  const viewers =
    videoLos.length && learners.length
      ? await tx<{ learningObjectId: string; viewers: number }[]>`
            select learning_object_id, count(*)::int as viewers from video_watch
            where learning_object_id in ${tx(videoLos.map((lo) => lo.id))} and user_id in ${tx(learners.map((l) => l.id))}
            group by learning_object_id
          `
      : [];
  return videoLos.map((lo) => {
    const durationMs = lo.durationSeconds * 1000;
    const counts = new Map(watch.filter((w) => w.learningObjectId === lo.id).map((w) => [w.bucket, w.viewers]));
    const n = Math.max(Math.ceil(durationMs / WATCH_BUCKET_MS), counts.size ? Math.max(...counts.keys()) + 1 : 0);
    return {
      learningObjectId: lo.id,
      title: lo.title,
      durationMs,
      viewers: viewers.find((v) => v.learningObjectId === lo.id)?.viewers ?? 0,
      buckets: Array.from({ length: n }, (_, i) => ({ startMs: i * WATCH_BUCKET_MS, viewers: counts.get(i) ?? 0 })),
    };
  });
}

/** Per-learner progress (of what counts for each, ADR 0559) and completion likelihood. */
function learnerForecasts(los: LearningObject[], activity: Activity, shares: Map<string, number>, now: number) {
  const { learners, ownProgress, ownAttempts } = activity;
  return learners.map((l) => {
    const rows = ownProgress.filter((p) => p.userId === l.id);
    const mine = ownAttempts.filter((a) => a.userId === l.id);
    const lastSeen = Math.max(...rows.map((r) => r.updatedAt.getTime()), ...mine.map((a) => a.createdAt.getTime()));
    const quizzes = mine.filter((a) => los.find((lo) => lo.id === a.learningObjectId)?.type === "quiz");
    const averageScore = quizzes.length ? quizzes.reduce((s, a) => s + Number(a.score), 0) / quizzes.length : null;
    const recentFailures = mine.filter((a) => !a.passed && now - a.createdAt.getTime() < 14 * DAY_MS).length;
    const progressShare = shares.get(l.id)!;
    const daysInactive = (now - lastSeen) / DAY_MS;
    return {
      ...l,
      progress: progressShare,
      daysInactive,
      ...completionProbability({ progress: progressShare, daysInactive, averageScore, recentFailures }),
    };
  });
}

/** The twenty learners least likely to finish, among those who have not finished yet. */
function atRiskOf(perLearner: ReturnType<typeof learnerForecasts>) {
  return perLearner
    .filter((l) => l.progress < 1)
    .sort((a, b) => a.probability - b.probability)
    .slice(0, 20)
    .map((l) => ({
      userId: l.id,
      name: l.name,
      progress: l.progress,
      daysInactive: Math.floor(l.daysInactive),
      completionProbability: l.probability,
      factors: l.factors,
      why: l.why,
    }));
}

/**
 * One course's analytics as the person sees them; not found for a course they may not see. Runs inside the
 * organisation's transaction, every query in the order the figures are built.
 */
export async function courseAnalytics(tx: Tx, user: Claims, id: string): Promise<CourseAnalytics> {
  const course = await catalog.getCourse(tx, id);
  if (!course) throw notFound("course");
  if (!(await seesCourse(tx, user, id))) throw notFound("course");
  const los = course.modules.flatMap((m) => m.learningObjects);
  const loIds = los.map((lo) => lo.id);
  const skillEstimates = await staffEstimateState(tx, user.tid);
  const empty: CourseAnalytics = {
    courseId: id,
    learners: 0,
    completionRate: 0,
    averageProgress: 0,
    funnel: [],
    items: [],
    skills: [],
    skillEstimates,
    videos: [],
    atRisk: [],
    branches: [],
  };
  if (!loIds.length) return empty;

  const activity = await courseActivity(tx, loIds);
  const { learners } = activity;
  const funnel = funnelOf(los, activity.ownProgress);
  const items = itemAnalysis(los, activity.ownAttempts);
  const skillRows = await skillGaps(tx, los, learners, skillEstimates);
  const videos = await videoDropOff(tx, los, learners);
  const shares = await countedShares(tx, id, learners);
  const now = Date.now();
  const perLearner = learnerForecasts(los, activity, shares, now);
  const atRisk = atRiskOf(perLearner);

  return {
    courseId: id,
    learners: learners.length,
    completionRate: learners.length ? perLearner.filter((l) => l.progress >= 1).length / learners.length : 0,
    averageProgress: learners.length ? perLearner.reduce((s, l) => s + l.progress, 0) / learners.length : 0,
    funnel,
    items,
    skills: skillRows,
    skillEstimates,
    videos,
    atRisk,
    branches: await branchAnalytics(
      tx,
      course,
      learners.map((l) => l.id),
    ),
  };
}
