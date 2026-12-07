# Time zones

The rules are in ADR 0535: **whoever initiates an action decides its zone.** This page covers what an operator and a developer need to know. It grows with the bundles of the time-zone plan.

| Who initiates | Zone | Examples |
|---|---|---|
| The platform, for itself | the platform zone (`PLATFORM_TIME_ZONE`, Europe/Paris by default) | maintenance, clean-up and retention runs, monitoring, the platform's own counters and costs |
| A customer: an organisation or a person | the customer's zone | an organisation's plan month and statistics; a person's day quotas and date-only deadlines; purchases, terminations, requests |
| The operator as a company | `COMPANY_TIME_ZONE`, UTC by default | commission invoices, numbering years, payouts, seller, DAC7 and DSA reports |

Times are always **shown** in the zone of the person looking at them. Technical instants (rolling windows, API, MCP and webhook payloads, iCal `…Z`) stay instants.

## The accounting clock

`COMPANY_TIME_ZONE` controls the operator's accounting dates and defaults to `UTC`. It is read by `apps/api/src/time/zones.ts`, separately from the settings schema. The installer asks for `PLATFORM_TIME_ZONE`, which controls operational schedules; it does not ask for the accounting zone. Set the same IANA `COMPANY_TIME_ZONE` explicitly in both API environments before issuing documents. For native services edit `/etc/Academy-api.env` and `/etc/academy/admin/admin.env`, then restart both APIs. For Docker edit the portal's `deploy/docker/api.env` and the console's `docker/admin.env`, then recreate both API containers.

## The platform's clock

- `PLATFORM_TIME_ZONE` is an application setting, asked by `install.sh` and written to the API's settings (`/etc/Academy-api.env`) and the relay's (`/etc/academy/relay.env`). Without it the code takes Europe/Paris.
- The application sets the zone itself. Nothing on the server changes: no systemd unit, operating system or database server setting.
  - Node: the API's entry imports `src/time/set-process-zone.ts` first, which sets `process.env.TZ` before any other module reads a time. The relay does the same (`apps/relay/src/zone.ts`).
  - The database: every postgres.js client opens its sessions with `TimeZone = PLATFORM_TIME_ZONE` (`src/db/client.ts`, a startup parameter, the same as `SET TIME ZONE` on connect).
- **Start check.** The API and the relay refuse to start when PLATFORM_TIME_ZONE is no IANA zone (abbreviations like `CET`, offsets and `Etc/GMT±n` are refused), or when the database session or Node reports another zone after the start. The message names both. The usual cause is a time zone set on the database role (`ALTER ROLE … SET timezone`) or a `TimeZone` or `options` in the connection URL.
- **Where to see it.** `/readyz` shows `timeZone: {platform, database, node}`. The API also logs "the platform's clock" at its start.
- The installation's servers may stand anywhere: the platform zone stays what was chosen.

## The zones of people and organisations

- **A person** (ADR 0535 addendum Z2): `accounts.time_zone` is the zone they chose (null: automatic), `accounts.detected_time_zone` the zone their device last reported. Staff have one account per organisation, so a zone per organisation account too. Their effective zone: chosen, else the device's, else the organisation's of the session, else the platform's (`time/zones.ts`: `personZones`, `zoneOfPerson`). `PATCH /v1/me` takes `timeZone` (an IANA name or null); `GET /v1/me/account` returns `timeZone: {chosen, detected, organisation, effective}`.
- **The device's zone:** any client may send `X-Time-Zone` (the web app does with every request, `sessionHeaders`). The API stores it when it changes, at most once per session: Redis remembers the last one under `tz:<session>` (else `tz:acc:<account>`) for a day. Only an IANA name counts. It is personal data: kept for showing times and counting the person's own deadlines in their zone, only the last one, and in the person's data export.
- **An organisation:** `tenants.time_zone`, Europe/Paris for those from before; a new one takes its founder's zone from the sign-up (`SignupRequest.timeZone`), else the platform's. Its administrators change it under Organisation → Public page (`PATCH /v1/admin/organisation` with `timeZone`); the card says how far the organisation's days and month move, and the audit log keeps `organisation.time_zone_changed` with both zones. A new HR connection starts in it.
- The learning app sends no zone yet: its people count in their organisation's zone, else the platform's, until it does.

## The platform's own processes (stage 1)

What the platform runs and counts for itself takes its day, month and hour from the platform zone (ADR 0535 addendum Z3). The module `src/time/operation.ts` gives these boundaries: `operationPeriod(kind)`, `operationDay()` and `operationDailyRun(hour)`.

| What | Where | Boundary |
|---|---|---|
| The cap on what the platform's AI may cost in a day | `auth/premium.ts` `platformAiSpentToday` | the platform's day |
| Monthly budgets of the platform's AI providers and search accounts | `ai/spent.ts` `spentThisMonth` (the platform's scope), `commons/search.ts` `searchSpent` | the platform's month |
| Calls and costs of the platform's knowledge providers | `commons/providers.ts` (the platform's rows) | the platform's month |
| Verify and scout budgets of the platform's kits, the day the source check notes | `kits/sources-scout.ts` (the budgets), `kits/sources.ts` (the day the check notes) | the platform's month and day |
| Requests per platform proxy | `proxies/platform-proxies.ts` | the platform's month |
| Retention runs of the organisations and of the platform | `retention/engine.ts` `retentionDue`, `retention/platform.ts` `claimRetentionDay` | once per platform day, after 03:00 platform time (for Paris 01:00Z in summer, 02:00Z in winter) |
| Expired external evidence, shipping addresses of the former material module | `retention/engine.ts`, `jobs/retention.ts` `sweepMaterialAddresses` | the platform's day |
| The erasure log's 13 months, the transition after a move of the host names | `compliance/erasure-log.ts`, `config-host-move.ts` | months of the platform's calendar; `HOSTS_MOVED_AT` is a platform day |
| Invitations a new organisation may send per day | `auth/invite-quota.ts` | the platform's day (the hourly window of all new organisations stays a UTC hour: it counts no calendar day) |

The admin console's operating figures count the same way: the platform's AI providers and search accounts, the platform AI's cost today, proxies, the fleet's budgets, knowledge costs, and the lab's minutes and hours. So do the website assistant's day and budget.

Not stage 1, and not counted here: an organisation's AI budget and file reads per day, its providers' months and its plan month (stage 2, the organisation's zone), a person's day quotas (stage 2, their zone), and everything the company behind the platform issues (stage 3, UTC).

The evidence number of a restore check (`REST-<year>-<n>`) keeps the UTC year. It is a numbering series, given by two triggers: the portal's (migration 0485) and the console's (its migration 0021). Moving it would take a migration of each and would only change the hour or two around New Year.

### Rolling out stage 1

The boundaries above move once, by one or two hours: from the UTC day or month, or the database session's, to the platform's. Roll the change out between the 5th and the 25th of a month, never on a daylight-saving night. Portal, console and website go out together: the website writes its assistant's day and the console reads it.

No daily run happens twice on the day of the rollout: the retention runs keep one row per day (`platform_retention_runs.day`), and after 03:00 the platform's date is the same as the UTC one.

After the rollout, compare the month sums of payments and commission with the month before. Run this read-only query once before the rollout and once after it; the past months must not change:

```sql
select 'payments' as what, to_char(date_trunc('month', occurred_at, 'Europe/Paris'), 'YYYY-MM') as month,
  count(*) as entries, sum(amount_cents - coalesce(refunded_cents, 0)) as net_cents
from platform_payments where occurred_at >= date_trunc('month', now(), 'Europe/Paris') - interval '2 months' group by 2
union all
select 'commission', to_char(date_trunc('month', occurred_at, 'Europe/Paris'), 'YYYY-MM'), count(*), sum(commission_cents)
from marketplace_entries where commission_cents <> 0 and occurred_at >= date_trunc('month', now(), 'Europe/Paris') - interval '2 months' group by 2
order by 1, 2;
```

## An organisation's own boundaries (stage 2)

An organisation buys the plan, so what it uses and what runs for it counts in its own zone, `tenants.time_zone` (ADR 0535 addendum Z4a). The module `src/time/customer.ts` gives these boundaries: `tenantPeriod(sql, tenantId, kind)`, `periodIn(zone, kind)` and `tenantDay(sql, tenantId)`.

| What | Where | Boundary |
|---|---|---|
| The plan month: active learners, guests from other learning platforms, live and lab minutes, factory runs, the lab peak, the usage rows and the 80 % and 100 % mails | `billing/plans.ts` `planMonth`, `billing/runs.ts`, `billing/usage.ts` | the organisation's month |
| The day the course factory's prompts call today | `kits/job-day.ts` | the zone of whoever started the job: the person who ordered it, else the organisation, else the platform |
| A plan or beta plan given until a day | `billing/plans.ts` `effectivePlan`, `billing/beta-plans.ts` | until that day's end in the organisation's zone |
| The lab's "this month" of an organisation: its own pool, or its sessions in the shared one | `labs/stats.ts` | the organisation's month (the shared pool as a whole: the platform's) |
| The organisation's AI budget per day, and the month of its own AI connections and knowledge providers | `ai/gateway.ts` `admitTenant`, `ai/spent.ts`, `commons/providers.ts`, the knowledge map | the organisation's day and month |
| Work over the AI budget (analysis, embedding, topics, course generation, lesson revisions) | `knowledge/*` with `nextTenantDay` | waits for the organisation's next day |
| Files read per day, and whether its knowledge's confirmed validity has ended | `knowledge/limits.ts`, `knowledge/chunked.ts`, `knowledge/search.ts`, `knowledge/validity.ts`, `knowledge/compare.ts` | the organisation's day |

| The sales of the last 12 months, demand signals, expired job profile targets | `modules/commerce/learners.ts`, `companion/career.ts`, `modules/job-profiles/repo.ts` | the organisation's months and day |
| The reminder 30 days before an SSO secret expires; HR evidence "since" | `modules/sso/reminders.ts`, `hr/evidence.ts` | the organisation's day |
| The weekly team overview webhook; the Monday digests to administrators and leaders | `webhooks/timed.ts`, `modules/teams/reminders.ts`, `modules/teams/management-reminders.ts` | the organisation's ISO week; Mondays from 08:00 in its zone |
| Scheduled and saved reports | `modules/teams/report-subscriptions.ts`, `report-definition-schedule.ts` | Mondays or the first of the month at 08:00 in each recipient's own zone |
| A switch of provider, the erasure after it, an order of add-ons | `modules/organisation/contract-duties.ts`, `erasure.ts`, `billing/addon-orders.ts` | the zone kept at the request (`customer_time_zone`) |

"Today" in the data of an HR system is the HR connection's day (ADR 0045): the sync runs the connector's reading in the connection's zone.

Where one statement needs the zone, `tenantZoneSql`, `tenantDaySql` and `tenantPeriodStartSql` read it in the same statement: the organisation given, else the transaction's own (`withTenant`), else the platform's. The admin console counts the same day for its watch item on an organisation's AI budget and for the files read and AI tokens of today in its list of organisations.

The plan page says under its tiles which zone the months count in, and links to the setting (Organisation → Profile → General).

### Rolling out stage 2 for organisations

The boundaries above move once: from the UTC month or the database session's to the organisation's. For an organisation in Paris that is an hour or two; for one far away up to 14 hours. Roll it out between the 5th and the 25th of a month, never on a daylight-saving night: then the running month is the same in every zone, and no usage row or counter starts again.

## A person's own days (stage 2)

What a person uses on their own counts in their day, and a deadline with a date alone ends at 24:00 in their zone (ADR 0535 addendum Z4b). Their zone is the one they chose, else their device's, else their organisation's, else the platform's. The module `src/time/person.ts` gives these boundaries.

| What | Where | Boundary |
|---|---|---|
| The platform AI's requests per account | `auth/premium.ts` `admitPlatformAi` | the person's day |
| Voice minutes, model downloads | `modules/voice/minutes.ts`, `relay/sessions.ts`, `companion/model-routes.ts` | the person's day; a live session books on the day it began |
| The live tutor's and the presenter's minutes | `modules/integrations/live-tutor.ts`, `modules/presentations/presenter.ts` | since the person's day began |
| Pro given by hand until a day | `auth/premium.ts`, `companion/orders/points.ts`, `retention/platform.ts` | until that day's end in the person's zone |
| Pro's points month (Pro given by hand), insights, streak, monthly report | `companion/orders/points.ts`, `pro/core.ts`, `pro/report.ts` | the person's month and days |

A person's day never runs backwards and never begins twice. Redis keeps it per person (`pday:<who>`): when they move west, the running day goes on until their new zone reaches a later day; when they move east, or at midnight, the next day begins, at the earliest at the moment of the change. So no day has two counters and none is skipped while it runs. `countOnPersonDay` keeps the day and adds to a counter in one Redis call.

Two counts look personal but are the organisation's: the companion's statistics per day (`companion_stats`) and course orders per person and month count in the organisation's day and month.

### A learner's deadlines given as a date

A deadline given as a date alone ends at 24:00 of that day in each learner's own zone: "15 March" is 15:00Z for a learner in Tokyo and 04:00Z on the 16th for one in New York. It is held as the last millisecond before 24:00. `src/time/deadlines.ts` gives the SQL. Inside an organisation's transaction the zone comes from `member_time_zone(user)` (migration 0542), and the platform's own sweeps read it directly (`userZoneSql`).

| What | Where | Boundary |
|---|---|---|
| A course assigned to a class or to people with a date (`dueOn`) | `modules/classes/`, `modules/catalog/repo.ts`, `modules/teams/report-definitions.ts`, web `classes.tsx`, `course-access.tsx` | 24:00 of the date in each learner's zone, read when needed |
| A rule's "assign within N days", mentoring's assignments | `modules/rules/engine.ts`, `modules/mentoring/courses.ts` | the end of the learner's Nth day, or of the date |
| Required trainings: due, valid until, renewal | `modules/teams/records.ts` | the end of the learner's Nth day; valid to the end of the day months later |
| External evidence: completion day, validity, "not in the future" | `modules/teams/external-evidence.ts` | the learner's day; the entering person's today |
| Mails to learners about their trainings | `modules/teams/reminders.ts` | from 08:00 to 22:00 in their zone |
| A manager's manual reminder, once a day | `modules/teams/management-reminders.ts` | the day of the person it reaches |
| A rule's "overdue for N days" and "expiring within N days" | `modules/rules/engine.ts` | overdue: N calendar days after the deadline at the same time of day in the learner's zone; expiring: to the end of the learner's Nth day, as in the training reports |
| The escalation to leads and the line after 7 and 21 days | `modules/teams/management-reminders.ts` | N calendar days after the deadline at the same time of day in the learner's zone, as the rule triggers |
| The Teams tab's trainings | `modules/msteams/routes.ts` | a manager's people in their zone, my own in the zone I chose (else the device's), as in the web |

A deadline given as an instant (the automation API, MCP) stays that instant.

### A person's own contracts and requests

What a person buys, subscribes to, cancels or asks keeps the zone they were in (`customer_time_zone`, migration 0543): a trigger takes it on insert. A person without any zone gets the installation's platform zone: the API names it to every database session as `academy.platform_time_zone` (migration 0550); a session without it (psql, the console) keeps the column's default, Europe/Paris. Its mails name dates in that zone and moments with the zone's name.

| What | Where | Zone |
|---|---|---|
| Orders, course orders, offer purchases: the waiver in the confirmation | `modules/commerce/confirmation.ts` | the buyer's, kept |
| Pro: checkout words, confirmation, reminders, the trial's end | `premium/subscriptions.ts`, `premium/notify.ts`, `premium/texts.ts` | the person's, kept; the trial ends at the end of their day |
| Cancellation and withdrawal | `modules/terminations/routes.ts`, `modules/commerce/cancellation-confirmation.ts` | the person's, kept |
| The account's deletion mail | `modules/compliance/routes/account-deletion.ts` | the person's, when they ask |
| A data request's deadline to answer | `modules/privacy-requests/mail.ts` | the requesting person's, kept |
| A Mollie subscription's start date | `modules/commerce/offers/mollie-subscription.ts` | Mollie's own, Europe/Amsterdam |
| A completed round: the certificate's days | `modules/teams/certificates.ts`, `certificate-pdf.ts`, web `certificates/[id]` | the learner's at completion, kept |
| Pro's study blocks in the calendar file | `pro/core.ts` `plannerIcs`, `time/ical.ts` | the planner's, kept; `TZID` and VTIMEZONE |
| A live series | `modules/live/planning.ts` | its maker's, kept |

### Rolling out stage 2 for people

Roll it out with the console's view of Pro, between the 5th and the 25th of a month and never on a daylight-saving night. The day counters' keys are new, so each person's counters start once afresh on that day.

## The company's documents (stage 3)

What the company behind the platform issues or reports counts in its zone, UTC, fixed in the code (`COMPANY_TIME_ZONE`): neither the platform zone nor a customer's zone moves it. A document's number and its date come from one instant in one zone, so the year of the number is the year of the date. Each document keeps its zone (`time_zone`, migration 0539); documents from before keep `UTC` and print as they did.

| What | Where | Zone |
|---|---|---|
| The platform's own sale invoices: date, year of the number | `payments/marketplace-invoices.ts` | UTC, kept with the invoice |
| An organisation's own invoices (agency, own account): date, year of the number | `payments/invoice-numbers.ts` (`saleInvoiceZone`) | the organisation's, kept with the invoice (decision pending, F1) |
| Commission invoices: month, date, year of the number, the period summed, corrective invoices | `payments/commission-period.ts`, `payments/commission-invoices.ts` | UTC; a month can be invoiced from its end, 00:00 on the 1st of the next (F2, decided) |
| Payout statements: date, line dates, year of the number | `payments/marketplace-runs.ts`, `payments/marketplace-documents.ts` | UTC, kept with the run |
| The yearly sellers' report and DAC7: quarters, year, the default year | `payments/seller-report.ts` | UTC |
| The DSA's monthly active recipients | `compliance/dsa-recipients.ts` | UTC months |
| A companion policy profile's first day | `companion/policy-profiles.ts` | UTC |
| Notices of changed marketplace terms, the accounting retention year | `payments/marketplace-term-changes.ts`, `retention/platform.ts` | UTC |
| The DPA's time of acceptance | `legal/dpa-pdf.ts` | UTC, with the zone named |

A document names its zone once beside its date ("2027-01-01 (UTC)"). A commission invoice stores the period it sums (`period_start`, `period_end`); an open month runs from the end of the month before's invoice to the start of the month after's, so every sale is on exactly one invoice also over the move from Paris months to UTC months. Each entry names the invoice it is on (`commission_invoice_id`, migration 0546); a sale reported after its month's invoice was issued gets a corrective invoice for that month from the run every six hours, numbered in the year of its own date (ADR 0552).

### Rolling out stage 3

Roll out the portal (migration 0539) and the admin console in the same rollout, the portal first: both draw invoice numbers from the same counters. Choose a day between the 5th and the 25th of a month, not a Monday between 00:00 and 02:00 (the weekly payout cadence) and never a daylight-saving night. December closes a quarter and the year: roll out in December only with accounting's agreement, else between the 5th and the 25th of January.

Compare the monthly sums before and after with these read-only queries on the portal's database, and keep both results with the rollout's notes.

1. The commission per organisation and month, the platform zone's month beside the company's, for the last three months. A row where the two months differ is a sale in the boundary hour (23:00–24:00 in Paris on a month's last day); those are the only expected differences.

   ```sql
   select e.tenant_id,
     to_char(date_trunc('month', e.occurred_at, 'Europe/Paris'), 'YYYY-MM') as paris_month,
     to_char(date_trunc('month', e.occurred_at, 'UTC'), 'YYYY-MM') as company_month,
     sum(e.commission_cents) as commission, count(*) as entries
   from marketplace_entries e join orders o on o.id = e.order_id
   where o.sale_model = 'agency' and e.commission_cents <> 0
     and e.occurred_at >= date_trunc('month', now(), 'UTC') - interval '3 months'
   group by 1, 2, 3 order by 1, 3, 2;
   ```

2. The commission invoices issued: each one's amount against the sum over the period it stores. After the migration both columns must match for every invoice, the old ones included.

   ```sql
   select i.tenant_id, i.month, i.number, i.time_zone, i.period_start, i.period_end, i.gross_cents,
     (select coalesce(sum(e.commission_cents), 0) from marketplace_entries e join orders o on o.id = e.order_id
      where e.tenant_id = i.tenant_id and o.sale_model = 'agency'
        and e.occurred_at >= i.period_start and e.occurred_at < i.period_end) as summed
   from marketplace_commission_invoices i order by i.tenant_id, i.month desc;
   ```

   A difference on an invoice from before means a sale booked after that invoice was issued (a late notice). Since migration 0546 such a sale gets a corrective invoice (ADR 0552), see the next queries.

4. Late bookings (migration 0546, ADR 0552). Before the rollout: per invoice, the entries of its period booked after it was issued (they are on no invoice).

   ```sql
   select i.tenant_id, i.month, i.number, i.issued_at, count(e.id) as late_entries, sum(e.commission_cents) as late_commission
   from marketplace_commission_invoices i
   join marketplace_entries e on e.tenant_id = i.tenant_id and e.commission_cents <> 0
     and e.occurred_at >= i.period_start and e.occurred_at < i.period_end and e.created_at > i.issued_at
   join orders o on o.id = e.order_id and o.sale_model = 'agency'
   group by 1, 2, 3, 4 order by 1, 2;
   ```

   After the rollout every invoice's amount is the sum of the entries on it, and only late bookings from before the rollout are on none (the user's decision F3: they get no correction; `commissionCorrectionsFrom` stays at the rollout's moment):

   ```sql
   select i.number, i.corrects_id is not null as correction, i.gross_cents,
     (select coalesce(sum(e.commission_cents), 0) from marketplace_entries e where e.commission_invoice_id = i.id) as on_it
   from marketplace_commission_invoices i where i.gross_cents <> (select coalesce(sum(e.commission_cents), 0) from marketplace_entries e where e.commission_invoice_id = i.id);
   -- expected: no row, except old invoices whose entries did not come to their amount (the migration put all of their period on them)

   select e.tenant_id, e.occurred_at, e.created_at, e.commission_cents, i.number as month_invoice
   from marketplace_entries e join orders o on o.id = e.order_id and o.sale_model = 'agency'
   join marketplace_commission_invoices i on i.tenant_id = e.tenant_id and i.corrects_id is null
     and e.occurred_at >= i.period_start and e.occurred_at < i.period_end
   where e.commission_cents <> 0 and e.commission_invoice_id is null;
   -- expected six hours after the rollout: only entries booked before it (late bookings from before, F3)
   -- and watch the first run issue the finished month's own invoices (F5) in the rollout window
   ```

3. The invoice number counters: after the rollout each `(scope, year)` has only grown, and no year past the current one has appeared.

   ```sql
   select scope, year, last from marketplace_invoice_numbers order by scope, year;
   ```

4. The sellers' report's quarters for the current year in the console (Finance → Marketplace → Seller report), before and after: only sales in the boundary hour of a quarter's last day move to the next quarter.

Every document from before prints unchanged: its zone is `UTC`. The first invoice after the rollout carries its zone beside its date.

## Showing times in the portal

Everything is shown in the viewer's zone (ADR 0535 addendum Z6): the zone the person chose in My account, else their device's. The web learns the chosen zone with the session (`AuthResponse.user.timeZone`).

- In web code, format through `useI18n()`: `date`, `dateTime`, `time` for instants, `day` for a calendar day (`YYYY-MM-DD`), `today()` for the viewer's day. Never `toLocale*String` or `new Date().toISOString().slice(0, 10)` of your own.
- `datetime-local` inputs go through `toZonedInput` and `fromZonedInput` (`apps/web/src/lib/time-zone.ts`) with the viewer's zone (`useI18n().zone`).
- A calendar day is a civil date: shown as that day everywhere, never turned into a local midnight.
- `datetime-local` inputs say which zone they are read in ("Your time zone: …"). A live series is entered in that zone and keeps its wall clock over a change of time: a weekly 18:00 stays 18:00 in Paris after 25 October. Its zone is kept with the series (migration 0544).
- **Other people's deadlines** (a manager's team, compliance, training reports): the API gives each person's zone (`timeZone`, from `member_time_zone`), and the web shows the deadline's day in it, with the viewer's time beside it where the clocks differ: "15 Mar 2027 (24:00 in New York = 16 Mar 2027, 05:00 for you)" (`components/person-due.tsx`). The training report's CSV gives the days in each person's zone; "due by" on My team is the day the deadline falls on for the person. A mentoring task is overdue once its day has passed for the person it is for (`overdue`), whoever looks at it.
- A subscription's end (`until` of the plan page and of Pro) is the instant its term ends; a plan or Pro given by hand keeps its last day (`YYYY-MM-DD`).
- **"The last N days"** in a view for people are N calendar days, today included, from 00:00 in the zone of the side: the AI usage view (`GET /v1/admin/ai/usage`) gives `since` and `timeZone`, and the web says "Counted since 00:00 on … (zone)". The training report's "from", "until" and "expiring within N days" count in each person's days. Technical windows (rate limits, retention) stay rolling.
- An organisation's own invoice names an offer's paid period in the invoice's zone (`time_zone`, the organisation's); invoices from before (`UTC`) print as they did.
- **Mails** name days and times in the recipient's zone (`src/time/recipient.ts`: `zoneOfUser`, `accountZoneSql`, `mailDayIn`, `mailTimeIn`), a time with the zone's name: notices and statements of reasons, an organisation's administrators about support actions, training reminders (the learner's day), rule mails (the day of the person they are about), lab tasks, the lifting of a restriction, live sessions moved or called off. Maintenance mails are written per recipient, with the platform's time beside where it differs; the console's operator zone no longer chooses it. Someone who reported content without an account gets the zone of whoever handles the notice. A date column (a plan's or a secret's last day) stays that day.
- **Chat channels:** a live session's start in a Teams card is `{{DATE(…)}} {{TIME(…)}}`, in Slack `<!date^…>`: both show it in each reader's zone; the fallback text gives the organisation's time with its zone's name, never UTC. The Slack home tab names deadlines with `<!date>` too.
- **CSV:** a moment is ISO 8601 with the exporting person's offset (`isoInZone`, "2026-12-02T14:00:00+01:00"), such as the attendance sheet's confirmations; a column of days names the person's days (training reports).
- MCP, API and webhook payloads stay instants in UTC (`…Z`).
- **zone-check** reads the web as well: `toLocale*String` and `Intl.DateTimeFormat` without a `timeZone`, the local Date getters and setters, `getTimezoneOffset` and `toISOString().slice(0, 10)` are places outside `lib/i18n/index.tsx` and `lib/time-zone.ts`. A place right on purpose in the web names `// zone: viewer – <why>` (the browser's own zone, such as a spreadsheet's date without one).

The marketing website shows a visitor's dates in the device's zone, and the platform's own events (a maintenance) in the platform zone with its name. Each place is listed in its own repository's `docs/time-zones.md` (ADR 0535 addendum Z8).

## Calculations in answers from the knowledge

The knowledge assistant's dates, deadlines and time windows are worked out by the server (ADR 0542), in the customer's zones: "today" is the person's day in their zone; a time of the organisation's documents without a zone counts in the organisation's zone, which the answer says, and is also given in the person's time where that differs.

## Changing the platform zone

Changing it is an operation, never a runtime setting. It moves the platform's own boundaries: its daily runs, its own statistics and counters. A customer's periods and the company's documents (stage 3) don't follow it.

1. Choose a quiet time between the 5th and the 25th of a month, never on a daylight-saving night.
2. Set `PLATFORM_TIME_ZONE` to the new IANA name in the API's settings and in the relay's, on every server of the installation; the admin console and the website have the same setting in theirs.
3. Restart the services (`sudo systemctl restart Academy-api academy-relay`). Check `/readyz`: all three values name the new zone.
4. Note the change in the platform's operations log: from then on the platform's day and month start at the new zone's midnight.

## For developers

- Never rely on the process or session zone. Every calendar boundary names its zone (ADR 0535, point 3), with the module `apps/api/src/time/`:
  - `zones.ts`: `zoneOf(stage)` for the three stages (`operation`: the platform zone, `customer`: the customer's zone, `company`: `COMPANY_TIME_ZONE`, UTC) and `effectiveZone` for a person (chosen, else the device's, else the organisation's, else the platform's);
  - `calendar.ts`: `localDay`, `startOfLocalDay`, `endOfLocalDay` (the first instant of the next day, an exclusive bound), `periodOf(day|week|month|quarter|year, zone, at)` as `{ start, next, key }`, `addMonthsLocal`, `addDaysLocal`, `localWeekday`, and `addDays`/`addMonths` for calendar days without a zone;
  - `sql.ts`: `localDaySql`, `bucketSql`, `periodStartSql`, `inPeriodSql` (`[start, next)`);
  - `clock.ts`: `now()`, the one source of the instant (tests fix it with `atInstant` from `test/time.ts`);
  - `valid-zone.ts`: `isKnownZone`, an IANA name both Node and the database know (no abbreviations, offsets or `Etc/GMT±n`).
- **zone-check** (`pnpm lint`) refuses new calendar boundaries without a zone in `apps/api/src` and `apps/relay/src`: `current_date`, `now()::date`, a two-argument `date_trunc`, `toISOString().slice(0, 7|10)`, local Date getters and setters, `new Date(y, m, …)` and `toLocale*String` without `timeZone`. A place right on purpose names its stage: `// zone: operation|customer|company|utc – <why>` (`-- zone: …` in SQL). `zone-baseline.json` lists the places from before and may only shrink. A change that fixes a place leaves the baseline as it is (fewer places than allowed pass); the nightly baseline pull request lowers it for all changes at once.
- **Tests** count in the platform zone too: `test/zone-setup.ts` sets Node's zone before each test file (a `TZ` set in Git Bash doesn't reach Node on Windows), and `vitest.config.ts` sets it for the global set-up.
- **The zone shaker** runs the tests on `scripts/zone-shaker-tests.txt` with the database sessions in Pacific/Auckland (`TEST_DB_TIME_ZONE`) and Node in America/Los_Angeles (`TEST_TZ`); their results must not change. A pull request shakes them when its test choice holds one of them; `zone-shaker.yml` shakes all of them every night. Locally:

  ```bash
  TEST_TZ=America/Los_Angeles TEST_DB_TIME_ZONE=Pacific/Auckland bash <local test script> test/platform-zone.test.ts
  ```

  A test goes on the list once every boundary it reaches names its zone.
