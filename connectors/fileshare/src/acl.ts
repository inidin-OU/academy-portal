import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { DocumentAccess } from "@academy/connector-protocol";

const run = promisify(execFile);

/**
 * An account or group the file's permissions name for reading: its SID, with its name (`CONTOSO\HR`)
 * where the system knows it. Allowed to read, unless `deny` (an entry denying read).
 */
export type AclEntry = string | { sid: string; name?: string; deny?: boolean };

/** Reads who may read files: the accounts and groups allowed or denied to (null: unknown). */
export interface AclReader {
  read(paths: string[]): Promise<Map<string, AclEntry[] | null>>;
}

/** Everyone, authenticated users, the built-in users and a domain's users: the whole organisation. */
const EVERYONE = new Set(["S-1-1-0", "S-1-5-11", "S-1-5-32-545"]);
const isEveryone = (sid: string) => EVERYONE.has(sid) || /^S-1-5-21-\d+-\d+-\d+-513$/.test(sid);
/** System, services, creator owner, administrators, backup operators, app packages: not people. */
const SERVICE = /^(S-1-5-(18|19|20|6|9)|S-1-3-\d+|S-1-5-32-(544|549|551)|S-1-5-80-.*|S-1-15-.*)$/;

/**
 * A file's readers as the portal matches them: everyone, or the Windows SIDs of accounts and groups
 * (matched with people through Microsoft Entra, whose groups synced from Active Directory carry their
 * SIDs, or through teams administrators map). SIDs name accounts and groups alike: reported as groups.
 */
export function accessFromSids(entries: AclEntry[] | null): {
  access: DocumentAccess | null;
  restricted: boolean | null;
} {
  if (!entries) return { access: null, restricted: null };
  const all = entries.map((e) => (typeof e === "string" ? { sid: e } : e));
  // A denied read wins over every allowed one, also through a group (Windows). Who is in which group
  // isn't known here, so "everyone but them" can't be told: nobody reads the file through the portal.
  if (all.some((e) => e.deny && !SERVICE.test(e.sid))) return { access: { readers: [], labels: [] }, restricted: true };
  const named = all.filter((e) => !e.deny);
  if (named.some((e) => isEveryone(e.sid)))
    return { access: { readers: [{ kind: "everyone", system: "org", id: "org" }], labels: [] }, restricted: false };
  const bySid = new Map<string, string | undefined>();
  for (const e of named) if (!SERVICE.test(e.sid) && !bySid.get(e.sid)) bySid.set(e.sid, e.name || undefined);
  const readers = [...bySid].map(([id, name]) => ({
    kind: "group" as const,
    system: "ad",
    id,
    ...(name ? { name } : {}),
  }));
  return { access: { readers, labels: [] }, restricted: true };
}

/** FileSystemRights that let an account read a file's content. */
const READ_BITS = 0x1 | 0x80000000 | 0x10000000;

/**
 * Windows: one PowerShell per batch reads `Get-Acl` for every path (paths in on stdin, JSON out).
 * Inherited and explicit entries count, those allowing read and those denying it.
 */
function powershellReader(): AclReader {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$paths = [Console]::In.ReadToEnd() | ConvertFrom-Json
$out = @{}
foreach ($p in $paths) {
  $acl = Get-Acl -LiteralPath $p
  if ($null -eq $acl) { $out[$p] = $null; continue }
  $sids = New-Object System.Collections.Generic.List[object]
  foreach ($a in $acl.Access) {
    if (([int64][int]$a.FileSystemRights -band ${READ_BITS}) -eq 0) { continue }
    $deny = $a.AccessControlType -eq 'Deny'
    try {
      $sid = $a.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
      $name = $a.IdentityReference.Value
      $sids.Add(@{ sid = $sid; name = $(if ($name -ne $sid) { $name } else { $null }); deny = $deny })
    } catch {
      # A denial of someone the system can't name still denies: kept, so it isn't lost.
      if ($deny) { $sids.Add(@{ sid = $a.IdentityReference.Value; deny = $true }) }
    }
  }
  $out[$p] = $sids.ToArray()
}
$out | ConvertTo-Json -Compress -Depth 3`;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return {
    read: (paths) =>
      new Promise((done) => {
        const result = new Map<string, AclEntry[] | null>(paths.map((p) => [p, null]));
        const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
          windowsHide: true,
        });
        let stdout = "";
        ps.stdout.on("data", (c: Buffer) => (stdout += c.toString("utf8")));
        ps.on("error", () => done(result));
        ps.on("close", () => {
          try {
            const parsed = JSON.parse(stdout || "{}") as Record<string, AclEntry[] | AclEntry | null>;
            for (const [p, v] of Object.entries(parsed)) result.set(p, v === null ? null : Array.isArray(v) ? v : [v]);
          } catch {
            // Unknown permissions: the source's audience applies.
          }
          done(result);
        });
        ps.stdin.end(JSON.stringify(paths));
      }),
  };
}

/** Linux with a CIFS mount: `getcifsacl -r` per file (raw SIDs, entries allowing or denying read). */
function cifsReader(): AclReader {
  return {
    async read(paths) {
      const result = new Map<string, AclEntry[] | null>();
      for (const p of paths) {
        try {
          const { stdout } = await run("getcifsacl", ["-r", p], { timeout: 10_000 });
          const sids = stdout
            .split("\n")
            .map((l) => /^ACL:([^:]+):(ALLOWED|DENIED)\/[^/]*\/(.+)$/.exec(l.trim()))
            .filter(
              (m): m is RegExpExecArray =>
                m !== null && (/R|FULL|CHANGE/i.test(m[3]!) || (Number.parseInt(m[3]!, 16) & READ_BITS) !== 0),
            )
            .map((m): AclEntry => (m[2] === "DENIED" ? { sid: m[1]!, deny: true } : m[1]!));
          result.set(p, sids);
        } catch {
          result.set(p, null);
        }
      }
      return result;
    },
  };
}

/** The reader for this machine, or null where permissions can't be read. */
export async function systemAclReader(): Promise<AclReader | null> {
  if (process.platform === "win32") return powershellReader();
  try {
    await run("getcifsacl", ["-v"], { timeout: 5000 });
    return cifsReader();
  } catch {
    return null;
  }
}
