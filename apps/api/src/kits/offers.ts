import { CODE_CATALOG, currentCatalog, type EnvCatalog } from "../labs/environments/catalog.js";

/** What the platform offers for teaching and practice; the didactic design picks from it (the catalogue as it is now). */
export const platformOffers = (cat: EnvCatalog = currentCatalog()) =>
  [
    "Text lessons in Markdown, with code shown highlighted.",
    "Knowledge checks: multiple-choice and scenario questions with explanations, in a block and as a module's closing check; a final exam with a pass mark; certificates.",
    "Flashcards with spaced repetition.",
    "Diagrams drawn from text (flow, sequence, state, data model, mind map, comparison) and pictures or screenshots.",
    "Slides with a script, read aloud as a narrated video or by an avatar presenter.",
    "The light lab (practice lab-run, lab-web): one run of a small project in an isolated sandbox without network. A run gives the program's output for given input (check io), or for PHP up to ten page requests to the built-in web server with forms, cookies and a SQLite database for the run (check http). Fine for concept examples and small exercises; nothing lasts between runs.",
    "The container lab (practice lab-session, project-step): a session per learner and project in the course's environment, with its services running (a database), a command line also on a phone, buttons for start, run, test and build, a live preview of the learner's web app, files and database kept between sessions, and the learner's own Git repository. Checks: io, http, unit (the environment's test framework, by test name or a minimum passed), static (files exist, contain or exclude a pattern, php -l passes). For the project, for database work and for anything that needs state across steps.",
    "Project milestones: finishing one runs its checks in the project's environment; when they pass, a checkpoint keeps the commit, a tag milestone-<n> and the data, and the learner can go back to it.",
    `Lab environments, one per course, from the catalogue (base and building blocks by key): bases ${cat.bases.map((b) => `${b.key} (${b.title})`).join(", ")}; building blocks ${cat.blocks.map((b) => `${b.key} (${b.title}, ${b.kind}; ${b.bases.length === cat.bases.length ? "every base" : b.bases.join(", ")})`).join("; ")}.`,
    "The learner's own environment (practice local-lab), only where neither lab can run what the course needs (another operating system, a cluster, a product the lab doesn't have, access to hardware): the course gives a Docker Compose setup the learner runs on their computer, offline once the images are pulled. One block sets it up before its first use (start, stop, reset, a check that everything runs). The lab doesn't check what is done there: the task says what counts as done, and the learner checks it with the setup's check or hands in the result.",
    "Not offered yet: browser checks (e2e) against the preview.",
    "The AI learning companion answers questions on the course, looks at the learner's code and adapts the pace.",
  ].join("\n- ");
/** With the catalogue's stock, for what reads it outside a plan's step. */
export const PLATFORM_OFFERS = platformOffers(CODE_CATALOG);
