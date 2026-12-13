/**
 * What a container registry says about a tag now, for an organisation's security build (ADR 0602): the same look as
 * the console's src/registry.ts (its ADR 0017). Only manifests and the image's config are read, never a layer, with an
 * anonymous pull token and no credentials of ours, each request with a timeout. Only the public registries the lab
 * images' bases come from are asked: a recipe naming another host gets no answer, so the portal reaches out nowhere else.
 */

/** The fetch the lookups go through: the global one, or a fake in the tests. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** The registries asked, by the host a reference names (Docker Hub when it names none). */
const REGISTRIES: Record<string, string> = {
  "docker.io": "https://registry-1.docker.io",
  "ghcr.io": "https://ghcr.io",
  "mcr.microsoft.com": "https://mcr.microsoft.com",
  "quay.io": "https://quay.io",
};

/** Each request waits this long at most: a registry that hangs makes the look fail, it never holds the portal up. */
const TIMEOUT_MS = 20_000;
const timeout = () => AbortSignal.timeout(TIMEOUT_MS);

const INDEX = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");

/** An image reference taken apart: where the registry is, which repository, tag and digest it names. */
export interface ImageRef {
  /** The registry's host. */
  host: string;
  /** The repository on it: library/node for Docker Hub's official images. */
  repo: string;
  tag: string;
  digest: string | null;
}

/** name:tag@sha256:… as a Dockerfile's FROM names it; null for anything else (a stage, scratch, a variable). */
export function parseRef(ref: string): ImageRef | null {
  const m =
    /^(?:([a-z0-9.-]+\.[a-z]{2,}(?::\d+)?)\/)?([a-z0-9][a-z0-9._/-]*):([A-Za-z0-9_][A-Za-z0-9_.-]{0,127})(?:@(sha256:[0-9a-f]{64}))?$/.exec(
      ref,
    );
  const [, named, name, tag, digest] = m ?? [];
  if (!name || !tag) return null;
  const host = named ?? "docker.io";
  const repo = host === "docker.io" && !name.includes("/") ? `library/${name}` : name;
  return { host, repo, tag, digest: digest ?? null };
}

/** The image references a Dockerfile builds on by digest (its FROM lines). */
export function pinnedBases(dockerfile: string): string[] {
  return [...dockerfile.matchAll(/^\s*FROM\s+(?:--platform=\S+\s+)?(\S+@sha256:[0-9a-f]{64})/gim)].flatMap((m) =>
    m[1] ? [m[1]] : [],
  );
}

/** The reference again, with another digest. */
export const withDigest = (ref: string, digest: string) => `${ref.replace(/@sha256:[0-9a-f]{64}$/, "")}@${digest}`;

/** An anonymous pull token for the repository, as the registry's challenge asks (none needed: null). */
async function token(fetch: Fetcher, base: string, repo: string): Promise<string | null> {
  const probe = await fetch(`${base}/v2/`, { method: "GET", signal: timeout() });
  if (probe.status !== 401) return null;
  const challenge = probe.headers.get("www-authenticate") ?? "";
  const realm = /realm="([^"]+)"/.exec(challenge)?.[1];
  const service = /service="([^"]+)"/.exec(challenge)?.[1];
  if (!realm) throw new Error(`${base} asks for a sign-in the portal can't give`);
  const url = new URL(realm);
  if (service) url.searchParams.set("service", service);
  url.searchParams.set("scope", `repository:${repo}:pull`);
  const res = await fetch(url.toString(), { signal: timeout() });
  if (!res.ok) throw new Error(`${base}: no pull token (${res.status})`);
  const body = (await res.json()) as { token?: string; access_token?: string };
  return body.token ?? body.access_token ?? null;
}

/** What the tag stands for now: its digest (the index's, as a pull pins it) and when its linux/amd64 build was made. */
export async function tagNow(fetch: Fetcher, ref: ImageRef): Promise<{ digest: string; builtAt: Date } | null> {
  const base = REGISTRIES[ref.host];
  if (!base) return null;
  const bearer = await token(fetch, base, ref.repo);
  const headers = (accept: string) => ({ accept, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) });
  const get = async (path: string, accept: string) => {
    const res = await fetch(`${base}/v2/${ref.repo}/${path}`, { headers: headers(accept), signal: timeout() });
    if (!res.ok) throw new Error(`${base}/v2/${ref.repo}/${path}: ${res.status}`);
    return res;
  };
  const top = await get(`manifests/${ref.tag}`, INDEX);
  const digest = top.headers.get("docker-content-digest");
  if (!digest || !/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`${ref.repo}:${ref.tag}: no digest`);
  let manifest = (await top.json()) as {
    manifests?: { digest: string; platform?: { os?: string; architecture?: string } }[];
    config?: { digest: string };
  };
  if (manifest.manifests) {
    const amd64 = manifest.manifests.find((m) => m.platform?.os === "linux" && m.platform.architecture === "amd64");
    if (!amd64) throw new Error(`${ref.repo}:${ref.tag}: no linux/amd64 build`);
    manifest = (await (await get(`manifests/${amd64.digest}`, INDEX)).json()) as typeof manifest;
  }
  if (!manifest.config) throw new Error(`${ref.repo}:${ref.tag}: no config`);
  const config = (await (await get(`blobs/${manifest.config.digest}`, "application/json")).json()) as {
    created?: string;
  };
  const builtAt = new Date(config.created ?? "");
  if (Number.isNaN(builtAt.getTime())) throw new Error(`${ref.repo}:${ref.tag}: no build date`);
  return { digest, builtAt };
}

/** A base moved by a security build: its FROM reference before and after. */
export interface MovedBase {
  from: string;
  to: string;
}

/** Each base the Dockerfile pins by digest moved to its tag's build now; a base whose registry isn't asked stays. */
export async function refreshBases(
  dockerfile: string,
  fetch: Fetcher,
): Promise<{ dockerfile: string; bases: MovedBase[] }> {
  const bases: MovedBase[] = [];
  let out = dockerfile;
  for (const current of new Set(pinnedBases(dockerfile))) {
    const ref = parseRef(current);
    const found = ref && (await tagNow(fetch, ref));
    if (!found || found.digest === ref?.digest) continue;
    const next = withDigest(current, found.digest);
    out = out.split(current).join(next);
    bases.push({ from: current, to: next });
  }
  return { dockerfile: out, bases };
}
