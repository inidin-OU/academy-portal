// The web app's own files, for the tests that check the whole source (help links, route names, media
// addresses, text in JSX). One walk without a stat per entry, and the files read side by side: read one
// after the other, the ~1,100 files (10 MB) took more than 5 s in CI (runs 10054, 10098, 10196, 10216),
// where four runs share a runner host and its disk.
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

export interface SourceFile {
  /** The full path. */
  path: string;
  /** The path below the folder that was read, with forward slashes. */
  name: string;
  text: string;
}

/** Every file below `dir` whose file name `keep` accepts, ordered by path. */
export async function readSourceFiles(dir: string, keep: (fileName: string) => boolean): Promise<SourceFile[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((e) => e.isFile() && keep(e.name))
    .map((e) => join(e.parentPath, e.name))
    .sort();
  return Promise.all(
    paths.map(async (path) => ({
      path,
      name: relative(dir, path).replaceAll("\\", "/"),
      text: await readFile(path, "utf8"),
    })),
  );
}

/** A .ts or .tsx file that isn't a test. */
export const isSource = (fileName: string) => /\.tsx?$/.test(fileName) && !/\.test\.tsx?$/.test(fileName);

/**
 * For the hook or case that reads them: on a busy CI host the same reading legitimately took up to 10.6 s
 * (signed-in-media.test.ts in run 10216, which already had 60 s of its own), past the 5 s of a case and the
 * 10 s of a hook. A real hang still ends here.
 */
export const READ_SOURCES_TIMEOUT_MS = 60_000;
