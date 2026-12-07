// These stored course citations let the voice tests change access between a learner's live sessions.
import type { AuthResponse } from "@academy/contracts";
import { expect } from "vitest";
import { bearer, draftCourse, type TestContext } from "./helpers.js";

/** A restricted course and two stored answers that cite search results outside the spoken history window. */
export async function citedCourseHistory(ctx: TestContext, owner: AuthResponse, learner: AuthResponse) {
  const { sql } = ctx.services;
  const { course, lo } = await draftCourse(ctx.app, owner.token, "Wetland trees");
  const tenant = owner.user.tenantId;
  await sql`update courses set status = 'published', access = 'restricted' where id = ${course.id}`;
  await sql`insert into course_enrollments (tenant_id, course_id, user_id, source)
    values (${tenant}, ${course.id}, ${learner.user.id}, 'assigned')`;
  const created = await ctx.app.inject({
    method: "POST",
    url: "/v1/mentor/conversations",
    headers: bearer(learner.token),
    payload: { courseId: course.id },
  });
  expect(created.statusCode, created.body).toBe(201);
  const id = created.json().conversation.id as string;
  await sql`insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, api_content)
    select ${tenant}, ${learner.user.id}, ${id}, seq, case when seq % 2 = 1 then 'user' else 'assistant' end,
      'Practice turn ' || seq, to_jsonb('Practice turn ' || seq) from generate_series(1, 20) as turns(seq)`;

  const sources = [
    { courseId: course.id as string, learningObjectId: lo.id as string, kind: "video", title: "Alder" },
    { courseId: course.id as string, learningObjectId: null, kind: "course", title: "Wetland trees" },
  ];
  const passages = sources.map((s) => ({
    type: "search_result",
    source: `academy:${s.kind}:${s.learningObjectId ?? s.courseId}`,
    title: s.title,
    content: [{ type: "text", text: "Stored passage from the field guide" }],
    citations: { enabled: true },
  }));
  await sql`update mentor_messages set api_content = ${sql.json(passages)}, sources = ${sql.json(sources)}
    where conversation_id = ${id} and seq = 1`;
  const lessonAnswer = "The alder grows by the stream.";
  const courseAnswer = "The course covers wetland habitats.";
  for (const [index, answer] of [lessonAnswer, courseAnswer].entries()) {
    const content = [
      { type: "text", text: answer, citations: [{ type: "search_result_location", search_result_index: index }] },
    ];
    await sql`update mentor_messages set text = ${answer}, api_content = ${sql.json(content)}
      where conversation_id = ${id} and seq = ${18 + index * 2}`;
  }
  return { id, courseId: course.id as string, lessonId: lo.id as string, lessonAnswer, courseAnswer };
}
