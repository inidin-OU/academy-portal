/** Reading uploaded learning packages (cmi5, Tin Can, H5P): their manifest, checked, as units to launch. */
import { DOMParser, type Element } from "@xmldom/xmldom";
import { z } from "zod";
import type { ZipEntry } from "../../interop/zip.js";

/** When a cmi5 unit counts as done. */
export const MoveOn = z.enum(["Passed", "Completed", "CompletedAndPassed", "CompletedOrPassed", "NotApplicable"]);
/** One launchable unit of a package. */
export interface Unit {
  id: string;
  title: string;
  href: string;
  moveOn: z.infer<typeof MoveOn>;
  masteryScore?: number;
  launchParameters?: string;
  entitlementKey?: string;
}
/** What a package holds: its kind, title, course id, units and (cmi5) blocks. */
export interface PackageManifest {
  kind: "cmi5" | "xapi" | "h5p";
  title: string;
  units: Unit[];
  courseId: string;
  blocks?: { id: string; unitIds: string[] }[];
}
/** A package that can't be used; the message says why. */
export class PackageError extends Error {}
function fail(message: string): never {
  throw new PackageError(message);
}
const children = (e: Element, name: string): Element[] =>
  Array.from(e.childNodes).filter((n) => n.nodeType === 1 && (n as Element).localName === name) as Element[];
const child = (e: Element, name: string) => children(e, name)[0];
const txt = (e: Element | undefined) => (e?.textContent ?? "").trim();
const iri = (value: string) => {
  try {
    const u = new URL(value);
    if (!u.protocol || value.length > 2000) fail("activity id must be an absolute IRI of at most 2000 characters");
    return value;
  } catch {
    return fail("activity id must be an absolute IRI");
  }
};
/** A path inside the package, decoded; throws when it would leave the package. */
export function packagePath(value: string): string {
  let path: string;
  try {
    path = decodeURIComponent(value.split(/[?#]/)[0]!);
  } catch {
    return fail("invalid package path");
  }
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    path.includes(":") ||
    path.split("/").some((p) => !p || p === "." || p === "..")
  )
    fail("path leaves the package");
  return path;
}
function launch(value: string, names: Set<string>) {
  if (/^https:\/\//i.test(value)) {
    const u = new URL(value);
    if (u.username || u.password || u.hash) fail("unsafe launch URL");
    return value;
  }
  const path = packagePath(value);
  if (!names.has(path)) fail("launch file missing: " + path);
  return value;
}
function xmlFile(data: Buffer) {
  if (data.length > 2_000_000) fail("manifest too large");
  const xml = data.toString("utf8");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fail("XML entities and document types are forbidden");
  const doc = new DOMParser({
    onError: () => {
      throw new PackageError("invalid XML");
    },
  }).parseFromString(xml, "application/xml");
  if (!doc.documentElement) fail("empty manifest");
  return doc.documentElement!;
}
const dependency = z.object({
  machineName: z.string().regex(/^[A-Za-z][A-Za-z0-9.]*$/),
  majorVersion: z.number().int().nonnegative(),
  minorVersion: z.number().int().nonnegative(),
});
function json(files: Map<string, Buffer>, name: string): unknown {
  const data = files.get(name);
  if (!data || data.length > 5_000_000) fail("missing or oversized " + name);
  try {
    return JSON.parse(data.toString("utf8"));
  } catch {
    return fail("invalid JSON: " + name);
  }
}
/** Reads and checks a package's manifest from its files. Throws PackageError (or the schema's error). */
export function readPackage(files: ZipEntry[], packageId: string): PackageManifest {
  const map = new Map(files.map((f) => [f.name, f.data])),
    names = new Set(map.keys());
  if (files.some((f) => f.name.split("/").some((p) => p === "__proto__" || p === "constructor")))
    fail("reserved file path");
  const manifests = ["cmi5.xml", "tincan.xml", "h5p.json"].filter((n) => names.has(n));
  if (manifests.length !== 1) fail("provide exactly one cmi5.xml, tincan.xml or h5p.json at archive root");
  if (manifests[0] === "h5p.json") return readH5p(map, names, packageId);
  const root = xmlFile(map.get(manifests[0]!)!),
    units: Unit[] = [];
  const blocks: { id: string; unitIds: string[] }[] = [];
  const { title, courseId } =
    manifests[0] === "cmi5.xml" ? readCmi5(root, names, units, blocks) : readTinCan(root, names, units, packageId);
  if (!units.length || units.length > 200 || new Set(units.map((u) => u.id)).size !== units.length)
    fail("provide 1–200 distinct launchable activities");
  if (
    new Set([courseId, ...blocks.map((b) => b.id), ...units.map((u) => u.id)]).size !==
    1 + blocks.length + units.length
  )
    fail("duplicate course structure identifier");
  return {
    kind: manifests[0] === "cmi5.xml" ? "cmi5" : "xapi",
    title: title || units[0]!.title,
    courseId,
    units,
    blocks,
  };
}

/** An H5P package: h5p.json, its content and every library it names (no cycles, assets present). */
function readH5p(map: Map<string, Buffer>, names: Set<string>, packageId: string): PackageManifest {
  const h = z
    .object({
      title: z.string().min(1).max(300),
      mainLibrary: z.string(),
      preloadedDependencies: z.array(dependency).min(1),
    })
    .parse(json(map, "h5p.json"));
  const content = json(map, "content/content.json");
  if (!content || Array.isArray(content) || typeof content !== "object") fail("invalid H5P content");
  const seen = new Set<string>(),
    active = new Set<string>();
  const visit = (d: z.infer<typeof dependency>) => {
    const dir = d.machineName + "-" + d.majorVersion + "." + d.minorVersion;
    if (active.has(dir)) fail("cyclic H5P dependency");
    if (seen.has(dir)) return;
    if (active.size >= 50 || seen.size >= 1000) fail("H5P dependency graph is too large");
    active.add(dir);
    const lib = z
      .object({
        machineName: z.string(),
        majorVersion: z.number(),
        minorVersion: z.number(),
        preloadedJs: z.array(z.object({ path: z.string() })).optional(),
        preloadedCss: z.array(z.object({ path: z.string() })).optional(),
        preloadedDependencies: z.array(dependency).optional(),
        dynamicDependencies: z.array(dependency).optional(),
      })
      .parse(json(map, dir + "/library.json"));
    if (lib.machineName !== d.machineName || lib.majorVersion !== d.majorVersion || lib.minorVersion !== d.minorVersion)
      fail("H5P library version mismatch");
    for (const f of [...(lib.preloadedJs ?? []), ...(lib.preloadedCss ?? [])])
      if (!names.has(dir + "/" + packagePath(f.path))) fail("missing H5P library asset");
    for (const dep of [...(lib.preloadedDependencies ?? []), ...(lib.dynamicDependencies ?? [])]) visit(dep);
    active.delete(dir);
    seen.add(dir);
  };
  if (!h.preloadedDependencies.some((d) => d.machineName === h.mainLibrary)) fail("missing H5P main library");
  h.preloadedDependencies.forEach(visit);
  return {
    kind: "h5p",
    title: h.title,
    courseId: "urn:academy:package:" + packageId,
    units: [{ id: "urn:academy:h5p:" + packageId, title: h.title, href: "__h5p", moveOn: "CompletedOrPassed" }],
  };
}

/** A cmi5 course structure: its assignable units, in blocks to any depth (pushed into units and blocks). */
function readCmi5(root: Element, names: Set<string>, units: Unit[], blocks: { id: string; unitIds: string[] }[]) {
  if (
    root.localName !== "courseStructure" ||
    root.namespaceURI !== "https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd"
  )
    fail("unsupported cmi5 structure");
  const course = child(root, "course");
  if (!course) fail("missing cmi5 course");
  const courseId = iri(course.getAttribute("id") ?? "");
  const title = txt(child(course, "title"));
  const walk = (node: Element, depth = 0) => {
    if (depth > 30 || blocks.length > 200) fail("course structure is too deep or too large");
    for (const e of Array.from(node.childNodes).filter((n) => n.nodeType === 1) as Element[]) {
      if (e.localName === "au") {
        const score = e.getAttribute("masteryScore"),
          mode = e.getAttribute("moveOn") || "NotApplicable";
        const entitlement = txt(child(e, "entitlementKey")),
          params = txt(child(e, "launchParameters"));
        units.push({
          id: iri(e.getAttribute("id") ?? ""),
          title: txt(child(e, "title")) || "AU",
          href: launch(txt(child(e, "url")), names),
          moveOn: MoveOn.parse(mode),
          ...(score ? { masteryScore: z.number().min(0).max(1).parse(Number(score)) } : {}),
          ...(params ? { launchParameters: params } : {}),
          ...(entitlement ? { entitlementKey: entitlement } : {}),
        });
      } else if (e.localName === "block") {
        const start = units.length;
        walk(e, depth + 1);
        blocks.push({ id: iri(e.getAttribute("id") ?? ""), unitIds: units.slice(start).map((u) => u.id) });
      }
    }
  };
  walk(root);
  return { title, courseId };
}

/** A Tin Can package: each activity with a launch file (pushed into units). */
function readTinCan(root: Element, names: Set<string>, units: Unit[], packageId: string) {
  if (root.localName !== "tincan") fail("unsupported Tin Can structure");
  const activities = child(root, "activities");
  if (!activities) fail("missing activities");
  for (const a of children(activities, "activity")) {
    const href = txt(child(a, "launch"));
    if (!href) continue;
    units.push({
      id: iri(a.getAttribute("id") ?? ""),
      title: txt(child(a, "name")) || "Activity",
      href: launch(href, names),
      moveOn: "CompletedOrPassed",
    });
  }
  return { title: units[0]?.title ?? "", courseId: "urn:academy:package:" + packageId };
}
