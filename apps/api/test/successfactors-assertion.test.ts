import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DOMParser } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import { odataDay, successFactorsAssertion } from "../src/hr/successfactors.js";
import { workdayValue } from "../src/hr/workday.js";

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privateKey = keys.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();

describe("the SuccessFactors assertion (ADR 0070)", () => {
  it("is a SAML 2.0 bearer assertion for the technical user, signed so SuccessFactors can check it", () => {
    const now = new Date("2026-10-27T12:00:00Z");
    const xml = Buffer.from(
      successFactorsAssertion({
        clientId: "API_KEY_1",
        userId: "sfapi<&>",
        tokenUrl: "https://api.sf.test/oauth/token",
        privateKey,
        now,
      }),
      "base64",
    ).toString();
    expect(xml).toContain("<saml2:Issuer>API_KEY_1</saml2:Issuer>");
    expect(xml).toContain(">sfapi&lt;&amp;&gt;</saml2:NameID>");
    expect(xml).toContain('Recipient="https://api.sf.test/oauth/token"');
    expect(xml).toContain("<saml2:Audience>www.successfactors.com</saml2:Audience>");
    expect(xml).toContain('NotOnOrAfter="2026-10-27T12:10:00Z"');
    expect(xml).toContain('<saml2:Attribute Name="api_key"><saml2:AttributeValue>API_KEY_1</saml2:AttributeValue>');
    expect(xml).toMatch(/<\/saml2:Issuer><Signature/);
    expect(xml).toContain("rsa-sha256");

    const doc = new DOMParser().parseFromString(xml, "text/xml");
    const signature = doc.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "Signature")[0]!;
    const check = new SignedXml({ publicCert: publicKey });
    check.loadSignature(signature.toString());
    expect(check.checkSignature(xml)).toBe(true);
    // A changed user breaks it.
    const forged = xml.replace("sfapi&lt;&amp;&gt;", "admin");
    const recheck = new SignedXml({ publicCert: publicKey });
    recheck.loadSignature(signature.toString());
    const holds = (() => {
      try {
        return recheck.checkSignature(forged);
      } catch {
        return false;
      }
    })();
    expect(holds).toBe(false);
  });

  it("refuses a key that is not one", () => {
    expect(() =>
      successFactorsAssertion({
        clientId: "a",
        userId: "b",
        tokenUrl: "https://x.test/oauth/token",
        privateKey: "not a key",
      }),
    ).toThrow(/private key/);
  });

  it("reads OData and Workday values", () => {
    expect(odataDay("/Date(1580515200000)/")).toBe("2020-02-01");
    expect(odataDay("/Date(1580515200000+0000)/")).toBe("2020-02-01");
    expect(odataDay("2020-02-01T00:00:00")).toBe("2020-02-01");
    expect(odataDay("")).toBeNull();
    expect(workdayValue([{ Descriptor: "Berlin" }, { Descriptor: "Köln" }])).toBe("Berlin");
    expect(workdayValue({ ID: "WD-1" })).toBe("WD-1");
    expect(workdayValue(true)).toBe("1");
    expect(workdayValue(" x ")).toBe("x");
  });
});
