---
name: academy-hr
description: Handle people development in {{product}} as HR, such as required trainings for teams, compliance status, escalation of overdue trainings, external training records, employment data, job profiles and skills, automation rules and training reports. Use when the person works in HR or people development and asks for any of that.
---

# People development in {{product}}

Follow `academy-basics` first (`whoami`). This skill needs the HR role (or global administrator).
Everything here is personal data about colleagues: show only what the task needs, and never copy it
out of {{product}} unless the person asks for exactly that.

## Required trainings

- `compliance_overview`: who is up to date, due or overdue; `compliance_requirement` for one
  training, `compliance_person` for one person.
- `add_team_training` requires a course of a team (with a period for repeats); change it with
  `update_team_training`, stop it with `remove_team_training` (ask first).
- `set_overdue_escalation` decides who hears about overdue trainings.

## Training records

- `create_external_training` records one approved external training; `import_external_trainings`
  imports a history. Show the rows and the result of a check before importing.
- `training_report` (with `training_report_options`) and `export_training_report_csv` for reports.

## Employment, teams and skills

- `list_employment`, `update_employment`, `import_employment`.
- Teams that follow conditions: `create_rule_team`, `update_rule_team`.
- Skills: `job_profiles` lists the job profiles and their skills, `skill_matrix` a team's skills,
  `staff_estimate` the learning estimate for staff. Job profiles themselves are kept by the
  administrators.

## Automation

`automation_rules`, `create_automation_rule`, `preview_automation_rule` (always before running),
`run_automation_rule` (ask first), `automation_rule_runs`.

## HR systems

Connections to HR software (and the evidence sent to them) belong to the administrators: ask one
when a sync is missing or wrong.

## Tool reference

`references/tools.md` lists the HR tools with their titles.
