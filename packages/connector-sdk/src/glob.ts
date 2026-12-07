/**
 * Glob patterns for include/exclude settings, matched against `/`-separated paths, ignoring case
 * (file servers mostly do): `**` any folders, `*` any name part, `?` one character, `{a,b}` either.
 */
export function globToRegExp(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slash = glob[i + 2] === "/";
        out += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else out += "[^/]*";
    } else if (c === "?") out += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end < 0) out += "\\{";
      else {
        out += `(?:${glob
          .slice(i + 1, end)
          .split(",")
          .map(escape)
          .join("|")})`;
        i = end;
      }
    } else out += escape(c);
  }
  return new RegExp(`^${out}$`, "i");
}

const escape = (s: string) => s.replace(/[.+^$()|[\]\\]/g, "\\$&");

/** Whether a path is in: it matches an include pattern (or there are none) and no exclude pattern. */
export function pathFilter(include: string[], exclude: string[]): (path: string) => boolean {
  const inc = include.map(globToRegExp);
  const exc = exclude.map(globToRegExp);
  return (path) => {
    const p = path.replace(/\\/g, "/").replace(/^\/+/, "");
    return (inc.length === 0 || inc.some((r) => r.test(p))) && !exc.some((r) => r.test(p));
  };
}
