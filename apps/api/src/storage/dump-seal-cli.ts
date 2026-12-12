// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { createReadStream, createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { loadConfig } from "../config.js";
import { FileKeys, okmsWrapper, platformWrapper } from "../crypto/file-keys.js";
import { createSql } from "../db/client.js";
import { SealedStore } from "./sealed.js";
import { LocalDiskStore } from "./store.js";

/**
 * The dumps of the database before a migration, sealed like the stored files (ADR 0448): under the
 * platform's file key, which OVHcloud's KMS (or KMS_MASTER_KEY until then) opens. deploy/app-update.sh
 * runs it from the release:
 *
 *   node --env-file=/etc/Academy-api.env apps/api/dist/storage/dump-seal-cli.js seal <folder> <name> <plain file>
 *       the plain dump sealed into <folder>/<name>; the plain file is deleted
 *   … seal <folder> <name> -
 *       what comes on stdin sealed into <folder>/<name>: deploy/update/deploy.sh pipes pg_dump straight in, so
 *       nothing unsealed reaches the disk (the caller removes the file when pg_dump itself failed)
 *   … open <folder> <name> <out file>
 *       a sealed dump opened into <out file> (root only), for pg_restore
 *
 * Exit 3: nothing is sealed here (encryption off, or the database has no file key table yet, the
 * update that brings it): the dump stays as it is.
 */
const [command, folder, name, file] = process.argv.slice(2);
if (!["seal", "open"].includes(command ?? "") || !folder || !name || !file) {
  console.error("usage: dump-seal-cli.js seal|open <folder> <name> <file>");
  process.exit(2);
}
const config = loadConfig();
if (!config.files.encrypted) {
  console.log("files aren't encrypted here (FILES_ENCRYPTION): the dump stays as it is");
  process.exit(3);
}
const sql = createSql(config.databaseUrl, { max: 1, caFile: config.databaseCaFile });
let code = 0;
try {
  const [{ known }] = (await sql`select to_regclass('public.file_keys') is not null as known`) as unknown as [
    { known: boolean },
  ];
  if (!known) {
    console.log("no file keys in the database yet: the dump stays as it is");
    code = 3;
  } else {
    const platform = platformWrapper(config.kmsMasterKey);
    const okms = config.files.okms ? okmsWrapper(config.files.okms) : null;
    const keys = new FileKeys({ sql, preferred: okms ?? platform, wrappers: okms ? [okms, platform] : [platform] });
    const store = new SealedStore(new LocalDiskStore(folder), keys);
    if (command === "seal") {
      await store.put(name, file === "-" ? process.stdin : createReadStream(file));
      if (file !== "-") await rm(file, { force: true });
      console.log(`sealed: ${folder}/${name}`);
    } else {
      const body = await store.get(name);
      if (!body) throw new Error(`no dump ${folder}/${name}`);
      await pipeline(body, createWriteStream(file, { mode: 0o600 }));
      console.log(`opened: ${file}`);
    }
  }
} catch (err) {
  console.error(`!! ${(err as Error).message}`);
  code = 1;
} finally {
  await sql.end();
}
process.exit(code);
