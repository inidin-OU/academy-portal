import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Personio } from "../src/hr/personio.js";
import type { HrFieldMappings } from "@academy/contracts";

let server: Server;
let base: string;
let fault = "";
let personStatus = "ACTIVE";
let requests: string[] = [];
let attributes: { id: string; global_id?: string; label?: string; type?: string; value: unknown }[] = [];
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url!, "http://local");
    requests.push(url.pathname);
    const json = (body: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/v2/auth/token") return json({ access_token: "test-token", expires_in: 3600 });
    if (url.pathname === "/v2/persons") {
      if (fault === "redirect") {
        res.writeHead(302, { location: "/unexpected" });
        res.end();
        return;
      }
      if (fault === "malformed") return json({ _data: null });
      const next =
        fault === "foreign"
          ? "https://example.org/people"
          : fault === "cycle"
            ? "/v2/persons?limit=50"
            : fault === "path"
              ? "/unexpected"
              : undefined;
      return json({
        _data: [
          {
            id: "p1",
            email: "person@example.test",
            first_name: "A",
            last_name: "B",
            status: personStatus,
            custom_attributes: attributes,
          },
        ],
        _meta: { links: next ? { next: { href: next } } : {} },
      });
    }
    if (url.pathname === "/v2/org-units")
      return fault === "departments"
        ? json({ error: "unavailable" }, 503)
        : json({
            _data:
              fault === "unknown-department"
                ? []
                : [
                    { id: "d1", name: "Current" },
                    { id: "d0", name: "Old" },
                  ],
          });
    if (url.pathname === "/v2/workplaces") return json({ _data: [{ id: "w1", name: "Berlin" }] });
    if (url.pathname.endsWith("/employments"))
      return json({
        _data: [
          {
            id: "latest",
            status: "INACTIVE",
            employment_start_date: "2026-01-01",
            employment_end_date: "2026-09-01",
            office: { id: "w1" },
            org_units: [{ type: "department", id: "d1" }],
          },
          {
            id: "old",
            status: "ACTIVE",
            employment_start_date: "2020-01-01",
            office: { id: "w1" },
            org_units: [{ type: "department", id: "d0" }],
          },
        ],
      });
    return json({ _data: [] });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  fault = "";
  personStatus = "ACTIVE";
  requests = [];
  attributes = [];
});
const source = (mappings: HrFieldMappings = {}) =>
  new Personio({ clientId: "client", clientSecret: "secret" }, base, mappings);

describe("Personio complete snapshots", () => {
  it("maps separate names, email and status by stable source attribute IDs", async () => {
    attributes = [
      { id: "given", value: "Marie Anne" },
      { id: "family", value: "van Example" },
      { id: "mail", value: "NEW@example.test" },
      { id: "state", value: "INACTIVE" },
    ];
    const adapter = source({
      firstName: { by: "id", key: "given" },
      lastName: { by: "id", key: "family" },
      email: { by: "id", key: "mail" },
      status: { by: "id", key: "state" },
    });
    expect(await adapter.people()).toMatchObject([
      {
        firstName: "Marie Anne",
        lastName: "van Example",
        name: "Marie Anne van Example",
        email: "new@example.test",
        active: false,
      },
    ]);
    attributes[3]!.value = "unknown";
    await expect(adapter.people()).rejects.toMatchObject({ code: "hr_mapping_invalid" });
  });
  it("maps custom attributes through stable ids and returns definitions without personnel values", async () => {
    attributes = [
      { id: "a1", global_id: "staff-number", label: "Personalnummer", type: "STRING", value: "0042" },
      { id: "a2", label: "Department", type: "STRING", value: "Finance" },
      { id: "a3", label: "Department", type: "STRING", value: "Wrong duplicate label" },
    ];
    const adapter = source({
      employeeNumber: { by: "global_id", key: "staff-number" },
      department: { by: "id", key: "a2" },
    });
    expect(await adapter.people()).toMatchObject([{ fields: { employeeNumber: "0042", department: "Finance" } }]);
    expect(await adapter.fields()).toContainEqual({
      id: "a1",
      globalId: "staff-number",
      label: "Personalnummer",
      type: "STRING",
    });
    expect(JSON.stringify(await adapter.fields())).not.toContain("0042");
    attributes[0]!.label = "Changed label";
    expect(await adapter.people()).toMatchObject([{ fields: { employeeNumber: "0042" } }]);
  });

  it("distinguishes an explicitly empty custom value from a missing or ambiguous attribute", async () => {
    const adapter = source({ department: { by: "id", key: "a1" } });
    await expect(adapter.people()).rejects.toMatchObject({ code: "hr_mapping_invalid" });
    attributes = [{ id: "a1", value: "" }];
    expect(await adapter.people()).toMatchObject([{ fields: { department: null } }]);
    attributes.push({ id: "a1", value: "Ambiguous" });
    await expect(adapter.people()).rejects.toMatchObject({ code: "hr_mapping_invalid" });
  });

  it.each([{ value: "2026-02-30" }, { value: ["2026-03-01"] }, { value: null }, { value: "not a date" }])(
    "rejects invalid dates and non-scalar mapped values (%j)",
    async ({ value }) => {
      attributes = [{ id: "end", value }];
      await expect(source({ endDate: { by: "id", key: "end" } }).people()).rejects.toMatchObject({
        code: "hr_mapping_invalid",
      });
    },
  );

  it.each(["foreign", "cycle", "path", "redirect", "malformed", "departments", "unknown-department"])(
    "fails closed on %s instead of returning a partial population",
    async (kind) => {
      fault = kind;
      await expect(source().people()).rejects.toThrow();
      expect(requests).not.toContain("/unexpected");
      expect(requests.filter((p) => p === "/v2/persons")).toHaveLength(1);
    },
  );
  it("takes the latest employment and never reactivates an inactive person from an old employment", async () => {
    personStatus = "INACTIVE";
    expect(await source().people()).toMatchObject([
      { active: false, endDate: "2026-09-01", fields: { department: "Current", entryDate: "2026-01-01" } },
    ]);
  });
  it("does not turn an unspecified status into an employment exit", async () => {
    personStatus = "UNSPECIFIED";
    await expect(source().people()).rejects.toThrow("incomplete");
  });
});
