# Development keys

One rule for the portal and the admin console. Both repositories keep the same two files, word for word alike, and test them the same way:

- `apps/api/src/dev-keys.ts`: the rule.
- `apps/api/test/dev-key-cases.json`: its cases, tested by `apps/api/test/dev-keys.test.ts`.

## The rule

The known development keys and the other development settings hold only for a process on one machine:

| `NODE_ENV` | Development keys hold when |
|---|---|
| `production` | never |
| `development`, or not set | every database, every Redis and every address of its own (where browsers reach it) is on this machine |
| `test` | every database is on this machine; the tests' other addresses are made up |
| anything else | never |

Any other process is a server. A server must say `NODE_ENV=production`, which asks for its own keys. One that doesn't is refused at start.

On this machine means:

- `localhost`, `127.0.0.0/8` and `::1` as addresses;
- a Unix socket (a database URL without a host);
- for an address of its own only, also a subdomain of `localhost` (`app.localhost`): browsers keep it on the machine. A database or a Redis on such a name doesn't count, because its client asks the DNS.

A name is a name, also when it starts like an address: `127.db.example` is any host. A database URL with several hosts (the failover drill) counts only when every host is on this machine.

## What each product checks

| | Portal | Admin console |
|---|---|---|
| Databases | `DATABASE_URL` | `DATABASE_URL` and `CORE_DATABASE_URL` |
| Redis | `REDIS_URL` | none |
| Own addresses | `PUBLIC_WEB_URL`, `PUBLIC_API_URL` | `ADMIN_ORIGIN` |
| Development keys | `JWT_SECRET` (session key), the key-encryption key without `KMS_MASTER_KEY`, `AUTH_MODE=dev`, private outbound addresses | `ADMIN_DATA_KEY` |

## Changing the rule

Change both repositories in the same way: the rule, the cases and the two lines below. The test fails until the lines match the files.

- src/dev-keys.ts: 506fb44eb703a24ea8827625654842a55dabc28a4fd02515b3e515c6be0e1e9f
- test/dev-key-cases.json: 89e6ffa787a33653ea822de5bab22be7452189d768853e9dd84956fe6cde026a
