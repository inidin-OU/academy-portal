// Tests talk to no real network (ADR 0518): every outside service is a stand-in on 127.0.0.1, an
// injected fetch or a DNS stub. This guard watches the name lookups of a test worker: a name that is
// not local (localhost, *.test, *.example, *.invalid, the database's and Redis's hosts) is a test
// reaching out of the machine, and the lookup is refused. ACADEMY_TEST_NETWORK=watch only writes it
// to stderr, once per name and file, to list them without failing (how the first CI run found the one
// test that did, ADR 0518).
import dns from "node:dns";
import { isIP } from "node:net";

const LOCAL_NAMES = /^(?:localhost|.+\.localhost|.+\.test|.+\.example|.+\.invalid)$/i;
const hostOf = (url?: string) => {
  try {
    return url ? new URL(url).hostname : null;
  } catch {
    return null;
  }
};
const ours = new Set(
  [process.env.DATABASE_URL, process.env.REDIS_URL, process.env.TEST_DATABASE_URL, process.env.TEST_REDIS_URL]
    .map(hostOf)
    .filter((h): h is string => !!h),
);
const deny = process.env.ACADEMY_TEST_NETWORK !== "watch";
/** The worker runs file after file and node:dns is shared between them: patched once, the file read each time. */
const worker = globalThis as { __academyNetworkGuard?: boolean; __vitest_worker__?: { filepath?: string } };
const told = new Set<string>();

/** Throws, or with ACADEMY_TEST_NETWORK=watch tells once, when a test looks up a name outside the machine. */
function check(hostname: unknown): void {
  const host = String(hostname ?? "");
  if (!host || isIP(host) || LOCAL_NAMES.test(host) || ours.has(host)) return;
  const file = worker.__vitest_worker__?.filepath ?? "a test";
  const message = `network guard: ${file} looked up "${host}", a name outside the machine`;
  if (deny) throw new Error(`${message}: use a stand-in (ACADEMY_TEST_NETWORK=watch only lists them)`);
  if (told.has(`${file} ${host}`)) return;
  told.add(`${file} ${host}`);
  process.stderr.write(`${message}\n`);
}

type Fn = (...args: never[]) => unknown;
const guard = <T extends Fn>(fn: T): T => ((...args: Parameters<T>) => (check(args[0]), fn(...args))) as T;

if (!worker.__academyNetworkGuard) {
  worker.__academyNetworkGuard = true;
  dns.lookup = guard(dns.lookup);
  dns.promises.lookup = guard(dns.promises.lookup);
  dns.resolve = guard(dns.resolve);
  dns.promises.resolve = guard(dns.promises.resolve);
}
