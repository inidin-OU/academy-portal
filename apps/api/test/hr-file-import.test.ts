import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server as SshServer, utils } from "ssh2";
import type { HrRunView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { parseCsv } from "../src/hr/csv-file.js";

let ctx: TestContext;
const txt = new Map<string, string[]>();
const closers: (() => Promise<unknown>)[] = [];
beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  for (const close of closers) await close();
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function organisation() {
  const org = await signup(ctx.app);
  const c = (
    await call("POST", "/v1/admin/sso/connections", org.token, {
      provider: "microsoft",
      name: "Entra",
      directoryId: randomUUID(),
      clientId: "c",
      clientSecret: "secret-1234",
    })
  ).json().connection;
  const domain = `csv-${randomBytes(4).toString("hex")}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  return { org, domain };
}
const person = async (email: string) =>
  (
    await ctx.services.sql<
      {
        id: string;
        name: string;
        department: string | null;
        location: string | null;
        entryDate: string | null;
        managerId: string | null;
        suspendedAt: Date | null;
        employeeNumber: string | null;
      }[]
    >`
    select id, name, department, location, entry_date::text, manager_id, suspended_at, employee_number from users where email = ${email}`
  )[0];

/** Windows-1252 bytes of a text (the characters used here only). */
const cp1252 = (s: string) =>
  Buffer.from([...s].map((ch) => ({ ä: 0xe4, ö: 0xf6, ü: 0xfc, ß: 0xdf, é: 0xe9 })[ch] ?? ch.charCodeAt(0)));

/** A small SFTP server serving one file; its key decides the fingerprint. */
async function sftpServer(file: () => Buffer, port = 0) {
  // ssh2's generator writes about one ed25519 key in 200 a byte short (a public key with a leading
  // zero byte), which its own parser then refuses. Take the next key then.
  let keys = utils.generateKeyPairSync("ed25519");
  let parsed = utils.parseKey(keys.public);
  for (let i = 0; i < 20 && (parsed instanceof Error || Array.isArray(parsed)); i++) {
    keys = utils.generateKeyPairSync("ed25519");
    parsed = utils.parseKey(keys.public);
  }
  const blob = (parsed as { getPublicSSH(): Buffer }).getPublicSSH();
  const fp = `SHA256:${createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`;
  const { STATUS_CODE } = utils.sftp;
  const server = new SshServer({ hostKeys: [keys.private] }, (client) => {
    client
      .on("authentication", (auth) => {
        if (auth.method === "password" && auth.username === "export" && auth.password === "pw") auth.accept();
        else auth.reject(["password"]);
      })
      .on("ready", () =>
        client.on("session", (accept) =>
          accept().on("sftp", (open) => {
            const sftp = open();
            const attrs = () => ({ mode: 0o100644, uid: 0, gid: 0, size: file().length, atime: 0, mtime: 0 });
            sftp.on("STAT", (id, path) =>
              path === "/out/people.csv" ? sftp.attrs(id, attrs()) : sftp.status(id, STATUS_CODE.NO_SUCH_FILE),
            );
            sftp.on("OPEN", (id, path) =>
              path === "/out/people.csv"
                ? sftp.handle(id, Buffer.from("h"))
                : sftp.status(id, STATUS_CODE.NO_SUCH_FILE),
            );
            sftp.on("FSTAT", (id) => sftp.attrs(id, attrs()));
            sftp.on("READ", (id, _h, offset, length) => {
              const data = file();
              if (offset >= data.length) return sftp.status(id, STATUS_CODE.EOF);
              sftp.data(id, data.subarray(offset, offset + length));
            });
            sftp.on("CLOSE", (id) => sftp.status(id, STATUS_CODE.OK));
          }),
        ),
      );
    client.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const close = () => new Promise((resolve) => server.close(resolve));
  closers.push(close);
  return { port: (server.address() as AddressInfo).port, fingerprint: fp, close };
}

describe("people from a CSV file (ADR 0061)", () => {
  it("reads quotes, separators and a byte-order mark", () => {
    expect(parseCsv('﻿a;b;c\r\n"x;1";"say ""hi""";\n\n2;3;4', "auto")).toEqual([
      ["a", "b", "c"],
      ["x;1", 'say "hi"', ""],
      ["2", "3", "4"],
    ]);
    expect(parseCsv("a\tb\n1\t2", "auto")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("fetches a Windows export over HTTPS with basic sign-in, columns by name or chosen, managers by address", async () => {
    const { org, domain } = await organisation();
    let body = cp1252(
      [
        "E-Mail;Vorname;Nachname;Abteilung;Standort;Eintritt;Austritt;Status;Vorgesetzte",
        `joerg@${domain};Jörg;Müller;Einkauf;Köln;01.02.2020;;aktiv;`,
        `ute@${domain};Ute;Weiß;Einkauf;Köln;15.08.2022;;aktiv;joerg@${domain}`,
        `alt@${domain};Al;Tes;Einkauf;Köln;01.01.2010;31.12.2023;ausgetreten;`,
      ].join("\r\n"),
    );
    const server: HttpServer = createServer((req, res) => {
      if (req.headers.authorization !== `Basic ${Buffer.from("export:pw").toString("base64")}`) {
        res.writeHead(401);
        return res.end();
      }
      res.writeHead(200, { "content-type": "text/csv" });
      res.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => server.close(resolve)));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/people.csv`;
    const settings = {
      kind: "file",
      file: { transport: "https", url, auth: "basic", encoding: "windows-1252", delimiter: "auto" },
      fieldMappings: {
        email: { by: "id", key: "E-Mail" },
        firstName: { by: "id", key: "Vorname" },
        lastName: { by: "id", key: "Nachname" },
        department: { by: "id", key: "Abteilung" },
        location: { by: "id", key: "Standort" },
        entryDate: { by: "id", key: "Eintritt" },
        endDate: { by: "id", key: "Austritt" },
        status: { by: "id", key: "Status" },
        managerId: { by: "id", key: "Vorgesetzte" },
      },
    };
    expect(
      (await call("PUT", "/v1/admin/hr", org.token, { ...settings, clientId: "export", clientSecret: "wrong" })).json()
        .error,
    ).toBe("integration_key_invalid");
    const saved = await call("PUT", "/v1/admin/hr", org.token, { ...settings, clientId: "export", clientSecret: "pw" });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().connection.file).toMatchObject({ transport: "https", url, auth: "basic" });
    // Column names, not values, to choose from.
    const fields = (await call("GET", "/v1/admin/hr/fields", org.token)).json().fields as { id: string }[];
    expect(fields.map((f) => f.id)).toContain("Abteilung");
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(preview).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    const run = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json()
      .run as HrRunView;
    expect(run.status, run.error ?? "").toBe("succeeded");
    const jorg = (await person(`joerg@${domain}`))!;
    expect(jorg).toMatchObject({
      name: "Jörg Müller",
      department: "Einkauf",
      location: "Köln",
      entryDate: "2020-02-01",
    });
    // The manager column holds an address: matched to whoever has it in the file.
    expect((await person(`ute@${domain}`))!.managerId).toBe(jorg.id);
    expect(await person(`alt@${domain}`)).toBeUndefined();

    // Another address keeps nothing of the stored sign-in.
    expect(
      (
        await call("PUT", "/v1/admin/hr", org.token, { ...settings, file: { ...settings.file, url: `${url}?other` } })
      ).json().error,
    ).toBe("validation_failed");
    // A broken file stops the run and changes no one.
    body = cp1252(`E-Mail;Vorname\r\n"jörg@${domain};Jörg`);
    const failed = (await call("POST", "/v1/admin/hr/run", org.token)).json().run as HrRunView;
    expect(failed).toMatchObject({ status: "failed", errorCode: "hr_file_invalid" });
    expect((await person(`joerg@${domain}`))!.suspendedAt).toBeNull();
  });

  it("reads a DATEV master-data export by its German column names (ADR 0068)", async () => {
    const { org, domain } = await organisation();
    const body = cp1252(
      [
        "Pers.-Nr.;Vorname;Name;E-Mail;Ausgeübte Tätigkeit;Abteilung;Betriebsstätte;Eintrittsdatum;Austrittsdatum;E-Mail Vorgesetzter",
        `00012;Jörg;Müller;joerg@${domain};Einkäufer;Einkauf;Köln;01.02.2020 00:00:00;;`,
        `00013;Ute;Weiß;ute@${domain};Assistenz;Einkauf;Köln;15.08.2022;;joerg@${domain}`,
        `00014;Al;Tes;alt@${domain};Lager;Lager;Köln;01.01.2010;31.12.2023;`,
      ].join("\r\n"),
    );
    const server: HttpServer = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/csv" });
      res.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => server.close(resolve)));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/datev.csv`;
    const saved = await call("PUT", "/v1/admin/hr", org.token, {
      kind: "file",
      file: { transport: "https", url, encoding: "windows-1252", delimiter: ";", layout: "datev" },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().connection.file).toMatchObject({ layout: "datev", delimiter: ";" });
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(preview, preview.error ?? "").toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    const run = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json()
      .run as HrRunView;
    expect(run.status, run.error ?? "").toBe("succeeded");
    // "Name" is DATEV's surname, so the full name is first and last name together.
    const jorg = (await person(`joerg@${domain}`))!;
    expect(jorg).toMatchObject({
      name: "Jörg Müller",
      department: "Einkauf",
      location: "Köln",
      entryDate: "2020-02-01",
    });
    expect((await person(`ute@${domain}`))!.managerId).toBe(jorg.id);
    expect(await person(`alt@${domain}`)).toBeUndefined();
    // The same file in the standard layout lacks the academy's column names.
    await call("PUT", "/v1/admin/hr", org.token, {
      kind: "file",
      file: { transport: "https", url, encoding: "windows-1252", delimiter: ";" },
    });
    const standard = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(standard).toMatchObject({ status: "failed", errorCode: "hr_file_invalid" });
  });

  it("over SFTP, trusts the host key only after confirmation and stops when it changes", async () => {
    const { org, domain } = await organisation();
    const csv = () =>
      Buffer.from(
        `email,firstName,lastName,department,employeeNumber,managerId\nmo@${domain},Mo,Maier,IT,1001,\nny@${domain},Ny,Nord,IT,1002,1001\n`,
      );
    const first = await sftpServer(csv);
    const file = { transport: "sftp", host: "127.0.0.1", port: first.port, path: "/out/people.csv" };
    const base = {
      kind: "file",
      file,
      clientId: "export",
      clientSecret: "pw",
      matchBy: "employee_number",
      ownedFields: ["department", "employeeNumber", "managerId"],
      fieldMappings: { employeeNumber: { by: "id", key: "employeeNumber" } },
    };
    const unknown = await call("PUT", "/v1/admin/hr", org.token, base);
    expect(unknown.statusCode).toBe(409);
    expect(unknown.json()).toMatchObject({ error: "hr_sftp_host_unconfirmed", fingerprint: first.fingerprint });
    expect(
      (
        await call("PUT", "/v1/admin/hr", org.token, {
          ...base,
          clientSecret: "nope",
          file: { ...file, hostKey: first.fingerprint },
        })
      ).json().error,
    ).toBe("integration_key_invalid");
    const saved = await call("PUT", "/v1/admin/hr", org.token, {
      ...base,
      file: { ...file, hostKey: first.fingerprint },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(JSON.stringify(saved.json())).not.toContain('"pw"');
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    const run = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json()
      .run as HrRunView;
    expect(run.status, run.error ?? "").toBe("succeeded");
    const mo = (await person(`mo@${domain}`))!;
    expect(mo).toMatchObject({ department: "IT", employeeNumber: "1001" });
    expect((await person(`ny@${domain}`))!.managerId).toBe(mo.id);

    // Same address, another key: the run stops and names the new key.
    await first.close();
    const second = await sftpServer(csv, first.port);
    expect(second.fingerprint).not.toBe(first.fingerprint);
    const changed = (await call("POST", "/v1/admin/hr/run", org.token)).json().run as HrRunView;
    expect(changed).toMatchObject({ status: "failed", errorCode: "hr_sftp_host_changed" });
  });
});
