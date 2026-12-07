/**
 * Pins the C2PA trust lists that ship with the portal (media/c2pa-trust-list.ts, written by
 * deploy/c2pa-trust-list.mjs): the same certificates byte for byte, the same subjects and the same source commit,
 * however the generated module is laid out.
 */
import { describe, expect, it } from "vitest";
import * as lists from "../src/media/c2pa-trust-list.js";
import { sha } from "./provenance-pin-files.js";

const BEGIN = "-----BEGIN CERTIFICATE-----";
const END = "-----END CERTIFICATE-----";
/** A list as the generator writes it: certificates one after the other, each line ending in a newline. */
const shape = (pem: string) => {
  const parts = pem.split(`${END}\n`);
  return parts.at(-1) === "" && parts.slice(0, -1).every((c) => c.startsWith(BEGIN) && c.lastIndexOf(BEGIN) === 0);
};

describe("the C2PA trust lists", () => {
  it("export the same five values", () => {
    expect(Object.keys(lists).sort()).toEqual([
      "C2PA_TRUST_LIST",
      "C2PA_TRUST_LIST_SOURCE",
      "C2PA_TRUST_LIST_SUBJECTS",
      "C2PA_TSA_TRUST_LIST",
      "C2PA_TSA_TRUST_LIST_SUBJECTS",
    ]);
  });

  it("come from the same commit of the C2PA's repository", () => {
    expect(lists.C2PA_TRUST_LIST_SOURCE).toBe("a95f2c4e4be7cd015c394fc5deb188683cbbc944");
  });

  it("hold the claim signers' certificates byte for byte", () => {
    expect(lists.C2PA_TRUST_LIST.length).toBe(38362);
    expect(sha(lists.C2PA_TRUST_LIST)).toBe("c7f59dfc9dbdcac0baf1e6d5374f1e81331ced44666a450d630b1583ed12061f");
    expect(lists.C2PA_TRUST_LIST.split(BEGIN)).toHaveLength(34);
    expect(shape(lists.C2PA_TRUST_LIST)).toBe(true);
    expect(lists.C2PA_TRUST_LIST_SUBJECTS).toHaveLength(33);
    expect(sha(JSON.stringify(lists.C2PA_TRUST_LIST_SUBJECTS))).toBe(
      "849d133c409526d178b96c27530c794fa67ad78987c1f8c78253a0bc8dac089b",
    );
  });

  it("hold the time-stamp authorities' certificates byte for byte", () => {
    expect(lists.C2PA_TSA_TRUST_LIST.length).toBe(29064);
    expect(sha(lists.C2PA_TSA_TRUST_LIST)).toBe("5e4296bc79dfe24949e9d37481c3fbcfbef09d55c0c81a55be91c0afd3878804");
    expect(lists.C2PA_TSA_TRUST_LIST.split(BEGIN)).toHaveLength(25);
    expect(shape(lists.C2PA_TSA_TRUST_LIST)).toBe(true);
    expect(lists.C2PA_TSA_TRUST_LIST_SUBJECTS).toHaveLength(24);
    expect(sha(JSON.stringify(lists.C2PA_TSA_TRUST_LIST_SUBJECTS))).toBe(
      "90640af1ec4f1d7d8c06393eb898899502ce26425ebed37193821e1d567c9100",
    );
  });
});
