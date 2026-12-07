# Security

## Reporting a vulnerability

Please report vulnerabilities privately, not in a public issue: use **Report a vulnerability** on the repository's **Security** tab (GitHub private vulnerability reporting).

Include what you found, how to reproduce it, and what an attacker could do with it. We confirm receipt within five working days, keep you informed while we fix it, and credit you in the release notes unless you'd rather not be named.

Please don't access other people's data, disrupt a service or keep data you came across while testing. Test against your own installation where you can ([docs/deploy.md](docs/deploy.md)).

## Supported versions

Academy is in a public beta. Fixes go into `main` and the next beta release; there are no maintained older versions yet.

## Running your own installation

Whoever runs Academy is responsible for its server, secrets and updates. Keep it on the latest release, keep `.env` files and keys out of the repository, and read [docs/configuration.md](docs/configuration.md) for the settings that protect it (for example `JWT_SECRET` and `KMS_MASTER_KEY`).
