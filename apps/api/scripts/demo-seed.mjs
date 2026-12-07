// Demo data for a local Academy (AUTH_MODE=dev): one organisation with an owner, an admin, a
// trainer and learners, courses with lessons and quizzes, a live session, a class and a group.
// Used for trying things out and for the screenshots in the help pages.
//
//   node apps/api/scripts/demo-seed.mjs [apiUrl]
//
// Sign in afterwards at http://localhost:3000/login with organisation "demo" and one of the
// e-mail addresses below (development sign-in needs no password).

const API = process.argv[2] ?? "http://localhost:4000";
const SLUG = "demo";

async function call(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const login = (email) => call("POST", "/v1/auth/dev-login", null, { tenantSlug: SLUG, email });

/** The ticket system is the admin console's (schema `platform`, ADR 0457): a database without the console lacks it. */
function ticketFailed(e) {
  console.warn(`ticket: ${e.message}`);
  if (/: 500 /.test(e.message))
    console.warn(
      "ticket: without the admin console the database has no ticket system; give it the tests' copy: " +
        "psql <DATABASE_URL> -f apps/api/test/console-tickets.sql (docs/development.md)",
    );
}

/**
 * A voucher: vouchers, sales and the other outsiders' functions need an organisation that serves
 * outsiders too (ADR 0485), so the demo organisation is switched to that first.
 */
async function voucher(token) {
  await call("PUT", "/v1/admin/organisation/audience", token, { audience: "external", staffInformed: true }).catch(
    (e) => console.warn(`audience: ${e.message}`),
  );
  await call("POST", "/v1/admin/vouchers", token, { code: "WELCOME20", percentOff: 20 }).catch((e) =>
    console.warn(`voucher: ${e.message}`),
  );
}

/** Turns a thrown error into a warning: the seed goes on without that part. */
const warn = (what) => (e) => console.warn(`${what}: ${e.message}`);

const reading = (title, body) => ({ type: "reading", title, durationSeconds: 300, skillTags: [], content: { body } });
const quiz = (title, questions) => ({
  type: "quiz",
  title,
  durationSeconds: 300,
  skillTags: [],
  content: { questions, passThreshold: 0.7 },
});
const q = (id, prompt, options, correct, explanation) => ({
  id,
  prompt,
  options: options.map((text, i) => ({ id: String.fromCharCode(97 + i), text })),
  correctOptionIds: correct,
  explanation,
});

/** A course with its modules and lessons, published when asked. */
async function course(trainer, title, summary, modules, publish) {
  const c = (await call("POST", "/v1/courses", trainer.token, { title, summary })).course;
  for (const m of modules) {
    const mod = (await call("POST", `/v1/courses/${c.id}/modules`, trainer.token, { title: m.title })).module;
    for (const lo of m.items) await call("POST", `/v1/modules/${mod.id}/learning-objects`, trainer.token, lo);
  }
  if (publish) await call("POST", `/v1/courses/${c.id}/publish`, trainer.token);
  return c;
}

/** Takes every lesson of a course: quizzes with the given answers, the rest marked as read. */
async function finish(session, courseId, answers) {
  const { course: c } = await call("GET", `/v1/courses/${courseId}`, session.token);
  for (const lo of c.modules.flatMap((m) => m.learningObjects)) {
    if (lo.type === "quiz")
      await call("POST", `/v1/learning-objects/${lo.id}/attempts`, session.token, {
        answers: answers[lo.title] ?? {},
      });
    else await call("PUT", `/v1/learning-objects/${lo.id}/progress`, session.token, { completed: true });
  }
}

async function main() {
  const made = await createOrganisation();
  if (!made) return;
  const { owner } = made;
  const users = await seedPeople(owner);
  const trainer = await login("trainer@demo.test");
  const firstAid = await firstAidCourse(trainer);
  const fireSafety = await otherCourses(trainer);
  const learner = await seedGroups({ owner, trainer }, users, firstAid);
  const { tom, aylin } = await seedActivity({ trainer, learner }, users, firstAid);
  await seedFinished({ tom, aylin, learner }, firstAid, fireSafety);
  await seedPastSession({ trainer, learner }, firstAid);
  await seedSetup(owner, trainer);
  await seedIntegrations(owner);

  console.log("Demo organisation 'demo' is ready. Sign in with owner@, admin@, trainer@ or learner@demo.test.");
}

/** The organisation with its owner's session (`{ owner }`); nothing when it exists already. */
async function createOrganisation() {
  let owner;
  try {
    // The organisation is made by the email's link (ADR 0422); the development API hands the token back.
    const asked = await call("POST", "/v1/tenants", null, {
      tenantName: "First Aid Academy",
      tenantSlug: SLUG,
      ownerName: "Sarah Klein",
      ownerEmail: "owner@demo.test",
    });
    owner = await call("POST", "/v1/tenants/confirm", null, { token: asked.devConfirmToken });
  } catch {
    console.log("The demo organisation exists already; nothing to do.");
    return;
  }
  return { owner };
}

/** The staff and learners, each with their age group stated, and the AI companion switched on. */
async function seedPeople(owner) {
  const people = [
    { email: "admin@demo.test", name: "James Walker", roles: ["org_admin"] },
    { email: "trainer@demo.test", name: "Laura Hughes", roles: ["trainer", "mentor"] },
    { email: "learner@demo.test", name: "Mia Scott", roles: ["student"] },
    { email: "tom@demo.test", name: "Tom Baker", roles: ["student"] },
    { email: "aylin@demo.test", name: "Aylin Demir", roles: ["student"] },
  ];
  const users = {};
  for (const p of people) users[p.email] = (await call("POST", "/v1/users", owner.token, p)).user;
  // Everyone states their age group and status, as the portal asks at the first sign-in (ADR 0216).
  for (const email of ["owner@demo.test", ...people.map((p) => p.email)]) {
    await call("PUT", "/v1/me/age", (await login(email)).token, { ageGroup: "18_plus", engagement: "employee" });
  }
  // The AI learning companion for the organisation's learners (Admin → Integrations; the local test model answers).
  await call("PUT", "/v1/admin/ai-for-learners", owner.token, { enabled: true });
  return users;
}

/** The published first aid course, with readings and checks. */
async function firstAidCourse(trainer) {
  const firstAid = await course(
    trainer,
    "First aid at work",
    "The basics of first aid for workplace first aiders: the emergency call, the recovery position and CPR.",
    [
      {
        title: "Basics",
        items: [
          reading(
            "The emergency call",
            `## Five questions

Call **112** and answer calmly:

1. **Where** is the emergency?
2. **What** happened?
3. **How many** are hurt?
4. **Which** injuries?
5. **Wait** for questions.

Hang up only when the control centre ends the call.`,
          ),
          reading(
            "The recovery position",
            `Put unconscious people who breathe normally into the **recovery position**. It keeps the airway open.

- Kneel beside them, bend the near arm upwards
- Lay the far arm across the chest, the hand against the cheek
- Bend the far leg and pull it towards you
- Tilt the head back, open the mouth slightly`,
          ),
          quiz("Check: the basics", [
            q(
              "q1",
              "Which number do you call in an emergency in Europe?",
              ["110", "112", "116 117"],
              ["b"],
              "112 is the European emergency number for ambulance and fire brigade.",
            ),
            q(
              "q2",
              "When do you put someone into the recovery position?",
              ["Unconscious and breathing normally", "Not breathing", "With any injury"],
              ["a"],
              "Without normal breathing you start CPR at once.",
            ),
          ]),
        ],
      },
      {
        title: "Resuscitation",
        items: [
          reading(
            "CPR",
            "Press **30 times** in the middle of the chest, 5–6 cm deep, 100–120 times a minute. Then give **2 rescue breaths**. Use an **AED** as soon as one is there.",
          ),
          quiz("Check: resuscitation", [
            q(
              "q1",
              "What is the ratio of compressions to breaths?",
              ["15 : 2", "30 : 2", "50 : 5"],
              ["b"],
              "30 chest compressions, then 2 rescue breaths.",
            ),
          ]),
        ],
      },
    ],
    true,
  );
  return firstAid;
}

/** The published fire safety course and an unpublished draft. */
async function otherCourses(trainer) {
  const fireSafety = await course(
    trainer,
    "Fire safety warden",
    "Preventing fires, reacting the right way and using extinguishers safely.",
    [
      {
        title: "Fire safety at work",
        items: [
          reading(
            "Classes of fire",
            "Class **A**: solids. **B**: liquids. **C**: gases. **D**: metals. **F**: cooking oils.",
          ),
        ],
      },
    ],
    true,
  );
  await course(
    trainer,
    "Data protection basics",
    "What every employee needs to know about personal data.",
    [
      {
        title: "Introduction",
        items: [reading("What is personal data?", "Any information about an identified or identifiable person.")],
      },
    ],
    false,
  );

  return fireSafety;
}

/** A live session tomorrow, a class, Mia's group, Creative Space and a team with a required training. */
async function seedGroups({ owner, trainer }, users, firstAid) {
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  tomorrow.setHours(10, 0, 0, 0);
  await call("POST", "/v1/live-sessions", trainer.token, {
    title: "First aid Q&A",
    description: "Your questions about the course, live with Laura Hughes.",
    scheduledStart: tomorrow.toISOString(),
    courseId: firstAid.id,
  });

  const cls = (
    await call("POST", "/v1/classes", trainer.token, {
      name: "First aiders 2026",
      description: "First aiders at the Manchester site",
    })
  ).class;
  await call("POST", `/v1/classes/${cls.id}/members`, trainer.token, {
    userIds: ["learner@demo.test", "tom@demo.test", "aylin@demo.test"].map((e) => users[e].id),
  });

  const learner = await login("learner@demo.test");
  await call("POST", "/v1/hubs", learner.token, {
    name: "First aid team Manchester",
    description: "Questions, tips and shared notes",
    courseId: firstAid.id,
  });

  // Creative Space with a room for the class (Manage → Organisation; the trainer opens the room).
  await call("PUT", "/v1/creative/settings", owner.token, { scope: "organisation", enabled: true });
  await call("POST", `/v1/creative/classes/${cls.id}/space`, trainer.token, {}).catch((e) =>
    console.warn(`creative room: ${e.message}`),
  );

  // A team with first aid as a required training: its members are enrolled.
  const team = (
    await call("POST", "/v1/teams", owner.token, {
      name: "Manchester site",
      description: "Everyone working at the Manchester site",
    })
  ).team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, {
    userIds: ["learner@demo.test", "tom@demo.test", "aylin@demo.test"].map((e) => users[e].id),
  });
  await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, {
    courseId: firstAid.id,
    kind: "mandatory",
    dueDays: 30,
    recurMonths: 24,
  });
  // James leads the team, so My team shows its people and their trainings.
  await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, {
    leads: [{ userId: users["admin@demo.test"].id, kind: "lead" }],
  }).catch((e) => console.warn(`team lead: ${e.message}`));

  return learner;
}

/** Mia's progress, a note, a question with its answer, a message and a ticket. */
async function seedActivity({ trainer, learner }, users, firstAid) {
  // Mia has started: two lessons read and the first check passed, so progress shows everywhere.
  const { course: detail } = await call("GET", `/v1/courses/${firstAid.id}`, learner.token);
  const lessons = detail.modules.flatMap((m) => m.learningObjects);
  for (const lo of lessons.filter((l) => l.type === "reading").slice(0, 2))
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, learner.token, { completed: true });
  const check = lessons.find((l) => l.type === "quiz");
  if (check)
    await call("POST", `/v1/learning-objects/${check.id}/attempts`, learner.token, {
      answers: { q1: ["b"], q2: ["a"] },
    }).catch((e) => console.warn(`quiz: ${e.message}`));

  // What learners leave behind: a note, a question to the trainer with its answer, a message between
  // course mates and a support ticket (Notes, Ask, Messages, Support tickets).
  const emergency = lessons.find((l) => l.type === "reading");
  await call("POST", "/v1/notes", learner.token, {
    learningObjectId: emergency.id,
    text: "Europe-wide emergency number: 112. Stay on the line until the control centre ends the call.",
  }).catch(warn("note"));
  const tom = await login("tom@demo.test");
  const aylin = await login("aylin@demo.test");
  try {
    const asked = await call("POST", `/v1/learning-objects/${emergency.id}/questions`, learner.token, {
      text: "Do I also call 112 when I'm travelling outside the EU?",
    });
    await call("POST", `/v1/inbox/${asked.id}/messages`, trainer.token, {
      body: "Not everywhere: 112 works in the EU and many other countries, but check the local number before you travel. In the US and Canada it is 911.",
    });
  } catch (e) {
    warn("question")(e);
  }
  await call("POST", "/v1/inbox", tom.token, {
    recipientIds: [users["learner@demo.test"].id],
    subject: "Practising CPR together?",
    body: "Shall we practise CPR on the manikin together on Friday after lunch?",
  }).catch(warn("message"));
  await call("POST", "/v1/tickets", learner.token, {
    subject: "Quiz result not shown",
    category: "problem",
    body: "I passed the first check, but my overview still shows it as open. Could you take a look?",
  }).catch(ticketFailed);

  return { tom, aylin };
}

/** Finished courses, ratings and the certificate for the required training. */
async function seedFinished({ tom, aylin, learner }, firstAid, fireSafety) {
  // Tom has finished first aid (a certificate for the required training); Tom and Aylin rated the fire
  // safety course, Mia has finished it but not rated it yet (Ratings, Rate a course, Certificates).
  const firstAidAnswers = { "Check: the basics": { q1: ["b"], q2: ["a"] }, "Check: resuscitation": { q1: ["b"] } };
  await finish(tom, firstAid.id, firstAidAnswers).catch(warn("tom first aid"));
  for (const [session, stars, comment] of [
    [tom, 5, "Short and clear. The classes of fire table is handy to keep."],
    [aylin, 4, "Good overview; a video on using an extinguisher would help."],
    [learner, null, null],
  ]) {
    try {
      await finish(session, fireSafety.id, {});
      if (stars) await call("PUT", `/v1/courses/${fireSafety.id}/rating`, session.token, { stars, comment });
    } catch (e) {
      warn("fire safety")(e);
    }
  }
}

/** A live session that took place, with a question nobody answered yet. */
async function seedPastSession({ trainer, learner }, firstAid) {
  // A live session that took place, with a question nobody answered yet (Live → questions to follow up).
  try {
    const past = (
      await call("POST", "/v1/live-sessions", trainer.token, {
        title: "First aid office hour",
        description: "Open questions after the first module.",
        scheduledStart: new Date(Date.now() + 60_000).toISOString(),
        courseId: firstAid.id,
      })
    ).session;
    await call("POST", `/v1/live-sessions/${past.id}/start`, trainer.token);
    await call("POST", `/v1/live-sessions/${past.id}/questions`, learner.token, {
      text: "How often does the first aid training need to be refreshed?",
    });
    await call("POST", `/v1/live-sessions/${past.id}/end`, trainer.token);
  } catch (e) {
    warn("past live session")(e);
  }
}

/** What trainers and administrators set up: a kit, a mentoring package, a voucher, a diagram, a whiteboard. */
async function seedSetup(owner, trainer) {
  // What trainers and administrators set up: a material kit, a mentoring package, a voucher.
  await call("POST", "/v1/kits", trainer.token, {
    title: "First aid practice kit",
    items: [
      { name: "Practice manikin", quantity: 1 },
      { name: "Face shield", quantity: 10, unit: "pcs" },
      { name: "Triangular bandage", quantity: 2 },
    ],
    instructions: "One kit per pair of learners.",
  }).catch((e) => console.warn(`kit: ${e.message}`));
  await call("POST", "/v1/mentors/me/packages", trainer.token, {
    title: "Three coaching sessions",
    description: "Prepare for your first aid refresher.",
    sessions: 3,
    validDays: 90,
  }).catch((e) => console.warn(`package: ${e.message}`));
  await voucher(owner.token);
  await call("POST", "/v1/diagrams", trainer.token, { title: "The chain of survival", type: "flow" }).catch((e) =>
    console.warn(`diagram: ${e.message}`),
  );
  await call("POST", "/v1/whiteboards", trainer.token, { title: "Recovery position step by step" }).catch((e) =>
    console.warn(`whiteboard: ${e.message}`),
  );
}

/** Microsoft sign-in with the Teams app, and the other integrations with example addresses. */
async function seedIntegrations(owner) {
  // A Microsoft sign-in with example ids (never used to sign in here) and the Teams app on it, so the
  // Teams section shows its setup steps (Manage → Integrations → Chat).
  try {
    const sso = (
      await call("POST", "/v1/admin/sso/connections", owner.token, {
        provider: "microsoft",
        name: "Company account",
        directoryId: "11111111-2222-4333-8444-555555555555",
        clientId: "66666666-7777-4888-9999-000000000000",
        clientSecret: "example-secret-not-used",
      })
    ).connection;
    await call("PUT", "/v1/admin/msteams", owner.token, { connectionId: sso.id, activity: true, bot: true });
    // A domain waiting for its DNS proof, as the sign-in page shows it.
    await call("POST", `/v1/admin/sso/connections/${sso.id}/domains`, owner.token, { domain: "academy.example.com" });
  } catch (e) {
    console.warn(`teams: ${e.message}`);
  }

  // The other integrations, with example addresses that lead nowhere: a webhook (its deliveries fail),
  // a learning platform (LTI), machine access for automations and a SCIM token.
  const tries = [
    [
      "webhook",
      () =>
        call("POST", "/v1/admin/webhooks", owner.token, {
          url: "https://hooks.example.com/academy",
          description: "HR system",
          events: ["person.created", "training.completed", "certificate.issued"],
        }),
    ],
    [
      "lti",
      () =>
        call("POST", "/v1/admin/lti/platforms", owner.token, {
          name: "Our Moodle",
          issuer: "https://moodle.example.com",
          clientId: "Xa8kq2LmP0",
          deploymentIds: ["1"],
          authLoginUrl: "https://moodle.example.com/mod/lti/auth.php",
          authTokenUrl: "https://moodle.example.com/mod/lti/token.php",
          jwksUrl: "https://moodle.example.com/mod/lti/certs.php",
        }),
    ],
    [
      "machine access",
      () =>
        call("POST", "/v1/integrations/machine-clients", owner.token, {
          name: "n8n automations",
          scopes: ["people:read", "people:write", "training:read"],
        }),
    ],
    ["scim", () => call("POST", "/v1/admin/scim/tokens", owner.token, { name: "Microsoft Entra provisioning" })],
  ];
  for (const [what, run] of tries) await run().catch((e) => console.warn(`${what}: ${e.message}`));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
