// n8n reads each node's icon next to its compiled file.
import { cpSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
for (const file of walk("src").filter((f) => f.endsWith(".svg"))) cpSync(file, join("dist", relative("src", file)));
