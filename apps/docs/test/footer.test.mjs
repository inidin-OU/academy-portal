// The docs site's footer (src/footer.mjs, ADR 0274): the operator's details and the legal links.
import assert from "node:assert/strict";
import { test } from "node:test";
import { footerOf, websiteOf } from "../src/footer.mjs";

const operator = {
  configured: true,
  product: "Test Academy",
  company: "Test Operator Ltd",
  address: ["1 Test Street", "10115 Test City", "Testland"],
  registrationNumber: "12345678",
  vatNumber: "XX123456789",
  email: "info@operator.test",
  phone: "+00 1",
  websiteUrl: "https://www.operator.test",
  websiteLabel: "www.operator.test",
};

test("the website is the docs site's host without docs., or the address given", () => {
  assert.equal(websiteOf("https://docs.academy.example/"), "https://academy.example");
  assert.equal(websiteOf("https://docs.academy.example", "https://www.example.org/x"), "https://www.example.org");
  assert.equal(websiteOf("https://handbooks.example"), null);
  assert.equal(websiteOf(undefined), null);
  assert.equal(websiteOf("", "not a url"), null);
});

test("the footer names the operator with address, contact, registry code and VAT number, and links the published legal texts", () => {
  const footer = footerOf(operator, { imprint: "own", privacy: "abc", terms: "def" }, "https://academy.example");
  assert.deepEqual(footer, {
    company: "Test Operator Ltd",
    address: ["1 Test Street", "10115 Test City", "Testland"],
    email: "info@operator.test",
    phone: "+00 1",
    registrationNumber: "12345678",
    vatNumber: "XX123456789",
    website: { url: "https://www.operator.test/", label: "www.operator.test" },
    legal: [
      { label: "Legal notice", url: "https://academy.example/legal/imprint" },
      { label: "Privacy policy", url: "https://academy.example/legal/privacy" },
    ],
  });
});

test("without the list of published texts it links the legal notice and the privacy policy", () => {
  const footer = footerOf(operator, null, "https://academy.example");
  assert.deepEqual(
    footer.legal.map((l) => l.label),
    ["Legal notice", "Privacy policy"],
  );
  assert.deepEqual(footerOf(operator, {}, null).legal, []);
});

test("without an operator, or one not configured, the footer names no one", () => {
  assert.equal(footerOf(null, null, "https://academy.example"), null);
  assert.equal(footerOf({ ...operator, configured: false }, null, null), null);
  assert.equal(footerOf({ ...operator, company: " " }, null, null), null);
});

test("only web addresses become links, unset details stay out", () => {
  const footer = footerOf(
    { ...operator, websiteUrl: "javascript:alert(1)", email: "not an address", vatNumber: null, phone: "" },
    {},
    null,
  );
  assert.equal(footer.website, null);
  assert.equal(footer.email, null);
  assert.equal(footer.vatNumber, null);
  assert.equal(footer.phone, null);
});
