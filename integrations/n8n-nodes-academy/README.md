# n8n-nodes-academy

n8n nodes for the Academy (ADR 0067), on the automation API v1 ([docs/integrations/api-v1.md](../../docs/integrations/api-v1.md)):

- **Academy Trigger** starts a workflow on the academy's events (a person accepted their invitation, a course was written, a training is overdue, a certificate was issued, …). It subscribes itself as a REST hook when the workflow is activated and unsubscribes when it is deactivated. Every delivery's signature is checked (Standard Webhooks).
- **Academy** does the steps of onboarding and offboarding:

| Resource | Operations |
| --- | --- |
| Person | Create or Update (found by email; new ones as learners, optionally invited), Get Many (by email or employee number), Send Invitation, Deactivate, Reactivate |
| Team | Add Member, Remove Member, Get Many |
| Required Training | Create (for a team), Get Many, Delete |
| Class | Create, Add Member (learner or teacher), Remove Member, Assign Course, Get Many |
| Enrollment | Create (a course or a programme, with a due date) |
| Program | Get Many |
| Course | Find or Create (by title), Get Many |
| Course Run | Create (the course factory writes a course for a trainer, within the organisation's budget), Get, Get Many, Cancel, Publish Course |
| Live Session | Register Person, Unregister Person, Get Many |
| Mentoring | Pair (mentor and mentee) |
| Training Record, Certificate | Get Many |

Every write sends an `Idempotency-Key` made of the execution, the node and the item, so a step n8n retries (*Retry On Fail*) is done once.

## Credential

In the academy, under Administration → Integrations → Machine access, create a machine client with the permissions the workflow needs:

| Node | Permissions |
| --- | --- |
| Trigger | Read webhooks, Manage webhooks |
| Person | Read people; Create people and change their employment fields |
| Team | Read teams; Add and remove team members |
| Required Training | Read required trainings; Give teams required trainings |
| Class | Read classes; Create classes and set their members; Enrol people in courses (Assign Course) |
| Enrollment | Enrol people in courses |
| Program | Read programmes |
| Course | Read courses; Find or create courses |
| Course Run | Read course runs; Have courses written (within the budget) |
| Live Session | Read live sessions; Register people for live sessions |
| Mentoring | Pair mentors and mentees |
| Training Record, Certificate | Read training rounds; Read certificates |

In n8n, create an **Academy API** credential with the API address, the client ID and the secret. n8n swaps them for a 15-minute token and fetches a new one when it expires.

## Limits

- The academy delivers only over HTTPS to a public address: n8n must be reachable from the internet. An organisation has at most 20 subscriptions.
- Names and email addresses are set when a person is created. Fields the organisation's HR system leads are refused when they differ.
- Teams synced from a directory, and teams that grant a role, are changed in the academy only. Administrators are deactivated in the academy only.
- A course run never spends more than the organisation's caps per course: a run whose caps are above them is refused (`409 above_budget`). Runs no longer wait for an approval (ADR 0253), so the event *Course Run Awaiting Approval*, still offered for older workflows, never arrives.

## Examples

- [`examples/hr-new-person-onboarding.json`](examples/hr-new-person-onboarding.json): the HR system posts a new person to a webhook; the workflow creates and invites them, adds them to their team (whose required trainings follow), puts them in the starting class, assigns the onboarding programme, and has a department course written if there is none yet.
- [`examples/course-written-assign-class.json`](examples/course-written-assign-class.json): when the course factory has written an onboarding course, it is published and assigned to the starting class with a due date.
- [`examples/course-completed-to-monday.json`](examples/course-completed-to-monday.json): when someone completes a course, the matching monday.com task is set to Done.

Replace the `REPLACE_WITH_…` ids after importing them.

## Development

`pnpm build` compiles to `dist`; `pnpm test` runs the tests against stand-ins for n8n, and checks every request body against the API's own schemas (`@academy/contracts`). The package is private until its first release on npm.
