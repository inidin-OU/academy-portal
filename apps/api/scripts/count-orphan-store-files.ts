/**
 * Counts what erased organisations and deleted courses left in the object store (ADR 0562 addendum, bundle S).
 * Read only: it lists folders on the disk store and asks the database which organisations and courses still exist;
 * it deletes nothing and prints numbers only (no keys, no names, no ids).
 *
 *   tsx scripts/count-orphan-store-files.ts            (with the API's environment: DATABASE_URL, STORAGE_DIR)
 *
 * 1. Files under `<area>/<organisation>/` of every area the erasure of an organisation clears (STORE_AREAS) whose
 *    organisation no longer exists: left by erasures from before an area was on the list.
 * 2. Lesson pictures under `lesson-pictures/<organisation>/<course>/` of an organisation that still exists, whose
 *    course no longer exists (and no row names them): left by a course that went before its pictures had rows, or
 *    by a copy whose transaction was rolled back.
 * Removing them is a deploy job of its own, after the owner's release.
 */
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import { STORE_AREAS } from "../src/modules/organisation/erasure.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const root = process.env.STORAGE_DIR;
const url = process.env.DATABASE_URL;
if (!root || !url) {
  console.error("set STORAGE_DIR and DATABASE_URL as the API has them");
  process.exit(2);
}

/** The folders in `dir` (none when it doesn't exist). */
async function folders(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

/** Files and bytes under `dir`, every level down. */
async function measure(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = await measure(path);
      files += inner.files;
      bytes += inner.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += (await stat(path)).size;
    }
  }
  return { files, bytes };
}

const sql = postgres(url, { max: 1 });
try {
  const tenants = new Set((await sql<{ id: string }[]>`select id::text from tenants`).map((t) => t.id));
  const courses = new Set((await sql<{ id: string }[]>`select id::text from courses`).map((c) => c.id));

  console.log("1. Files of organisations that no longer exist, by area:");
  let total = { files: 0, bytes: 0 };
  for (const area of STORE_AREAS) {
    let sum = { files: 0, bytes: 0 };
    for (const id of await folders(join(root, area))) {
      if (!UUID.test(id) || tenants.has(id.toLowerCase())) continue;
      const m = await measure(join(root, area, id));
      sum = { files: sum.files + m.files, bytes: sum.bytes + m.bytes };
    }
    if (sum.files) console.log(`   ${area}: ${sum.files} files, ${sum.bytes} bytes`);
    total = { files: total.files + sum.files, bytes: total.bytes + sum.bytes };
  }
  console.log(`   total: ${total.files} files, ${total.bytes} bytes`);

  let pictures = { files: 0, bytes: 0 };
  for (const tenant of await folders(join(root, "lesson-pictures"))) {
    if (!tenants.has(tenant.toLowerCase())) continue;
    for (const course of await folders(join(root, "lesson-pictures", tenant))) {
      if (!UUID.test(course) || courses.has(course.toLowerCase())) continue;
      const m = await measure(join(root, "lesson-pictures", tenant, course));
      pictures = { files: pictures.files + m.files, bytes: pictures.bytes + m.bytes };
    }
  }
  console.log(`2. Lesson pictures of courses that no longer exist: ${pictures.files} files, ${pictures.bytes} bytes`);
} finally {
  await sql.end();
}
