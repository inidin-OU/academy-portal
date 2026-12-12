import { describe, expect, it } from "vitest";
import { PeopleUpload, ConnectorManifest } from "@academy/connector-protocol";
import type { Entry } from "ldapts";
import { peopleLdap, toPeople } from "../src/connector";

const guid = (hex: string) => Buffer.from(hex, "hex");

describe("Active Directory / LDAP people", () => {
  it("has a manifest that answers people and syncs no documents", () => {
    const m = ConnectorManifest.parse(peopleLdap.manifest);
    expect(m.capabilities.people).toBe(true);
    expect(m.contentTypes).toEqual([]);
    // Every setting is set where the connector runs: the directory's password never reaches the portal.
    expect(m.settings.every((s) => s.scope === "local")).toBe(true);
  });

  it("maps entries to people, resolves managers by their entry, and reads switched-off accounts and expiry", () => {
    const entries: Entry[] = [
      {
        dn: "CN=Ada Admin,OU=Staff,DC=ex,DC=local",
        objectGUID: guid("33221100554477668899aabbccddeeff"),
        mail: "Ada@Ex.Local",
        givenName: "Ada",
        sn: "Admin",
        displayName: "Ada Admin",
        title: "Head of IT",
        department: "IT",
        physicalDeliveryOfficeName: "Berlin",
        employeeID: "E-1",
        userAccountControl: "512",
        accountExpires: "0",
      },
      {
        dn: "CN=Bo Bauer,OU=Staff,DC=ex,DC=local",
        objectGUID: guid("00112233445566778899aabbccddeeff"),
        userPrincipalName: "bo@ex.local",
        givenName: "Bo",
        sn: "Bauer",
        department: "IT",
        l: "Hamburg",
        manager: "cn=ada admin,ou=staff,dc=ex,dc=local",
        userAccountControl: "514",
        accountExpires: "133830144000000000",
      },
      { dn: "CN=No Id,OU=Staff,DC=ex,DC=local", mail: "noid@ex.local" },
      {
        dn: "CN=Cy,OU=Staff,DC=ex,DC=local",
        objectGUID: guid("ffeeddccbbaa99887766554433221100"),
        mail: "cy@ex.local",
        manager: "CN=Somebody,OU=Elsewhere,DC=ex,DC=local",
      },
    ];
    const people = toPeople(entries, "objectGUID");
    expect(people).toHaveLength(3);
    const [ada, bo, cy] = people;
    // objectGUID in its usual text form (first three parts little-endian).
    expect(ada!.externalId).toBe("00112233-4455-6677-8899-aabbccddeeff");
    expect(ada).toMatchObject({
      email: "ada@ex.local",
      firstName: "Ada",
      lastName: "Admin",
      name: "Ada Admin",
      active: true,
      endDate: null,
      fields: { jobTitle: "Head of IT", department: "IT", location: "Berlin", employeeNumber: "E-1" },
      managerExternalId: null,
    });
    expect(bo).toMatchObject({
      email: "bo@ex.local",
      active: false,
      fields: { location: "Hamburg" },
      managerExternalId: ada!.externalId,
    });
    expect(bo!.endDate).toMatch(/^2025-\d{2}-\d{2}$/);
    // A manager outside the search base is left as none.
    expect(cy!.managerExternalId).toBeNull();
    // What the connector uploads fits the protocol.
    expect(PeopleUpload.parse({ people }).people).toHaveLength(3);
  });

  it("takes a text id attribute as it is", () => {
    const [p] = toPeople([{ dn: "uid=dee,ou=people,dc=ex", entryUUID: "5f0c-uuid", mail: "dee@ex.org" }], "entryUUID");
    expect(p).toMatchObject({ externalId: "5f0c-uuid", active: true });
  });

  it("refuses plain ldap:// before connecting (ADR 0610)", async () => {
    const settings = { url: "ldap://dc01.example.local", baseDn: "DC=ex,DC=local", bindDn: "x", bindPassword: "y" };
    await expect(peopleLdap.test(settings as never)).rejects.toThrow(/starts with ldaps:/);
  });
});
