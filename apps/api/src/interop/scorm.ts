/** A SCORM 1.2 package's structure, read from its imsmanifest.xml (ADR 0041). */
export interface ScormManifest {
  title: string;
  /** The launchable units in the default organisation's order. */
  scos: { identifier: string; title: string; href: string; masteryScore: number | null }[];
}

export class ManifestError extends Error {}

interface Node {
  name: string;
  attrs: Record<string, string>;
  children: Node[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#"
      ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
      : ENTITIES[e.toLowerCase()]!,
  );

/** The local name: `adlcp:scormtype` → `scormtype`, case-insensitive. */
const local = (n: string) => n.slice(n.indexOf(":") + 1).toLowerCase();

/**
 * A small XML reader for manifests: elements, attributes and text. Document types and entity
 * declarations are refused (no entity expansion); processing instructions and comments skipped.
 */
function parse(xml: string): Node {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw new ManifestError("the manifest may not declare a document type or entities");
  const root: Node = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  const re =
    /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1]!;
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      if (local(stack.pop()?.name ?? "") !== local(m[2])) throw new ManifestError("the manifest is not well-formed");
    } else if (m[3]) {
      const attrs: Record<string, string> = {};
      for (const a of (m[4] ?? "").matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        attrs[local(a[1]!)] = decode(a[2] ?? a[3] ?? "");
      const node: Node = { name: m[3], attrs, children: [], text: "" };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6]) top.text += decode(m[6]);
  }
  if (stack.length !== 1) throw new ManifestError("the manifest is not well-formed");
  return root;
}

const kids = (n: Node | undefined, name: string) => (n?.children ?? []).filter((c) => local(c.name) === name);
const kid = (n: Node | undefined, name: string) => kids(n, name)[0];
const textOf = (n: Node | undefined) => (n?.text ?? "").trim();

/** Joins `xml:base` values and an href into a path inside the package; refuses ways out of it. */
function joinPath(...parts: string[]): string {
  const out: string[] = [];
  for (const part of parts.join("/").split("?")[0]!.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!out.length) throw new ManifestError("a path leaves the package");
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

export function readManifest(xml: string): ScormManifest {
  const doc = parse(xml);
  const manifest = kid(doc, "manifest");
  if (!manifest) throw new ManifestError("imsmanifest.xml has no manifest element");
  const version = textOf(kid(kid(manifest, "metadata"), "schemaversion"));
  if (/2004|CAM 1\.3/i.test(version) || /adlcp_v1p3|adlseq|imsss/i.test(xml))
    throw new ManifestError("this is a SCORM 2004 package; only SCORM 1.2 is supported");
  if (version && !/^1\.2$/.test(version)) throw new ManifestError(`unsupported SCORM version ${version}`);
  const orgs = kid(manifest, "organizations");
  const all = kids(orgs, "organization");
  const org = all.find((o) => o.attrs.identifier === orgs?.attrs.default) ?? all[0];
  const resources = kid(manifest, "resources");
  const base = manifest.attrs.base ?? "";
  const byId = new Map(kids(resources, "resource").map((r) => [r.attrs.identifier, r]));
  const scos: ScormManifest["scos"] = [];
  const walk = (items: Node[]) => {
    for (const item of items) {
      const ref = item.attrs.identifierref;
      const res = ref ? byId.get(ref) : undefined;
      if (res && res.attrs.href) {
        const href =
          joinPath(base, resources?.attrs.base ?? "", res.attrs.base ?? "", res.attrs.href) +
          (res.attrs.href.includes("?")
            ? `?${res.attrs.href.split("?")[1]}${item.attrs.parameters ? `&${item.attrs.parameters.replace(/^[?&]/, "")}` : ""}`
            : item.attrs.parameters
              ? `?${item.attrs.parameters.replace(/^[?&]/, "")}`
              : "");
        const mastery = textOf(kid(item, "masteryscore"));
        scos.push({
          identifier: item.attrs.identifier ?? ref!,
          title: textOf(kid(item, "title")) || ref!,
          href,
          masteryScore: mastery && !Number.isNaN(Number(mastery)) ? Number(mastery) : null,
        });
      }
      walk(kids(item, "item"));
    }
  };
  walk(kids(org, "item"));
  // A package without an organisation: its launchable resources in order.
  if (!scos.length) {
    for (const r of byId.values()) {
      if (r.attrs.href && (r.attrs.scormtype ?? "").toLowerCase() === "sco")
        scos.push({
          identifier: r.attrs.identifier!,
          title: r.attrs.identifier!,
          href: joinPath(base, r.attrs.href),
          masteryScore: null,
        });
    }
  }
  if (!scos.length) throw new ManifestError("the package has nothing to launch");
  return { title: textOf(kid(org, "title")) || scos[0]!.title, scos };
}
