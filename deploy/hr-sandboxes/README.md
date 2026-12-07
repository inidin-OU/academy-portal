# Trying an open-source HR system with the Academy

Setups to try the HR connection (ADR 0060) against a real instance. They are for testing only: no TLS, default passwords, data in local volumes. The Academy reaches self-hosted systems over **https from the internet** in production. For a test, run the Academy in development mode (`NODE_ENV` not `production`), where `http://localhost` addresses are accepted, or put the instance behind a tunnel with a public https address.

After the system runs, follow the help article *HR system* (Menu → Manage → Integrations → HR system) for the credentials.

## Odoo 18 / 19

`odoo/docker-compose.yml` starts Odoo with PostgreSQL:

```sh
cd deploy/hr-sandboxes/odoo
ODOO_VERSION=19 docker compose up -d   # or 18
```

Open http://localhost:8069, create a database (for example `hr`), install the **Employees** app, add a few employees with departments, work locations and managers, and archive one. Create an API key under Preferences → Account Security. In the Academy: system Odoo, address `http://localhost:8069`, database `hr`, your login and the key. Odoo 19 is read over JSON-2, Odoo 18 over JSON-RPC.

## Frappe HRMS

Frappe publishes the development setup with the HRMS app:

```sh
git clone https://github.com/frappe/hrms
cd hrms/docker
docker compose up
```

It serves http://localhost:8000 (user `Administrator`, password `admin`). Create a few employees with departments, branches and *Reports To*, and set one to *Left* with a relieving date. Under the user's settings → API Access, generate keys. Webhooks: Integrations → Webhook, document type Employee, events *after insert* and *on update*, the address the Academy shows, *Enable Security* with a secret.

## OrangeHRM 5

OrangeHRM publishes its own image and setup at https://github.com/orangehrm/orangehrm (see *Docker* in its README). After the installer, add employees with sub-units, locations, supervisors (Report-to) and terminate one. Under Admin → Configuration → Register OAuth Client, create a client with the redirect address the Academy shows after saving (`…/v1/hr/oauth/callback`) and copy its client id and secret. OrangeHRM only grants access through this authorisation: click *Allow access in OrangeHRM* in the Academy and agree once.

## Horilla

Horilla ships a compose file in its repository:

```sh
git clone https://github.com/horilla-opensource/horilla
cd horilla
docker compose up -d
```

It serves http://localhost:8000. Add employees with work information (department, job position, location, joining date, reporting manager). In the Academy: system Horilla, the address, and the user name and password of an account that may view all employees. Horilla lists active employees only; someone archived there is locked after two runs without them.

## What to check (the connector acceptance cases)

- The preview changes nothing; confirming creates and updates people.
- A change of department, of manager and a leaver arrive with the next run (or the webhook, for Frappe).
- Fields the HR system leads cannot be changed by hand, SCIM or CSV.
- A broken or partial answer (stop the HR system during a run) locks no one.
