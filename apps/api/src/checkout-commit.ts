import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const SHA = /^[0-9a-f]{40}$/;

/**
 * The commit of the checkout `dir` is in, read from its .git files: git itself may refuse a
 * checkout another user owns, or not be on the service's path.
 */
export function checkoutCommit(dir: string): string | null {
  for (let at = resolve(dir); ; at = dirname(at)) {
    const git = join(at, ".git");
    // A worktree's .git is a file pointing elsewhere; the server runs from a plain checkout.
    if (existsSync(git) && !existsSync(join(git, "HEAD"))) return null;
    if (existsSync(join(git, "HEAD"))) {
      const head = readFileSync(join(git, "HEAD"), "utf8").trim();
      if (SHA.test(head)) return head;
      const ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1];
      if (!ref || ref.includes("..")) return null;
      if (existsSync(join(git, ref))) {
        const sha = readFileSync(join(git, ref), "utf8").trim();
        return SHA.test(sha) ? sha : null;
      }
      // A ref git has packed: "<sha> <ref>" lines in packed-refs.
      const packed = existsSync(join(git, "packed-refs")) ? readFileSync(join(git, "packed-refs"), "utf8") : "";
      const line = packed.split("\n").find((l) => l.trim().endsWith(" " + ref));
      const sha = line?.split(" ")[0];
      return sha && SHA.test(sha) ? sha : null;
    }
    if (dirname(at) === at) return null;
  }
}
