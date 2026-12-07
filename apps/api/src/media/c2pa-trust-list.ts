/**
 * The C2PA trust lists: the certification authorities whose claim signing certificates count as
 * trusted (ADR 0295), and the time-stamp authorities whose time-stamps do (ADR 0417). Written by
 * deploy/c2pa-trust-list.mjs; don't edit by hand. The certificates are in parts under c2pa-trust-list/.
 * Source: c2pa-org/conformance-public, trust-list/C2PA-TRUST-LIST.pem and C2PA-TSA-TRUST-LIST.pem at a95f2c4e4be7cd015c394fc5deb188683cbbc944
 * (© C2PA, CC BY 4.0). 33 and 24 certificates, SHA-256 of the files 148c1c167e98dc909a0d5793d2feee1022aa60fef5c83a0d6b08f67f4446bc37 and eca8347ee71e31d226e00c85b15aca356116fefe6c26ed8c0ee1f954115b1990.
 */
import { C2PA_CA_PART_1 } from "./c2pa-trust-list/ca-1.js";
import { C2PA_CA_PART_2 } from "./c2pa-trust-list/ca-2.js";
import { C2PA_TSA_PART_1 } from "./c2pa-trust-list/tsa-1.js";
import { C2PA_TSA_PART_2 } from "./c2pa-trust-list/tsa-2.js";

/** The commit of c2pa-org/conformance-public the lists were taken at. */
export const C2PA_TRUST_LIST_SOURCE = "a95f2c4e4be7cd015c394fc5deb188683cbbc944";

/** Whose certificates these are, for the status pages. */
export const C2PA_TRUST_LIST_SUBJECTS: readonly string[] = [
  "CN=Google C2PA Media Services 1P ICA G3, O=Google LLC, C=US",
  "CN=Google C2PA Mobile A 1P ICA G3 L1, O=Google LLC, C=US",
  "CN=Google C2PA Mobile A 1P ICA G3, O=Google LLC, C=US",
  "CN=Google C2PA Mobile B 1P ICA G3 L1, O=Google LLC, C=US",
  "CN=Google C2PA Mobile B 1P ICA G3, O=Google LLC, C=US",
  "CN=Google C2PA Root CA G3, O=Google LLC, C=US",
  "CN=SSL.com C2PA RSA Root CA 2025, O=SSL Corporation, C=US",
  "CN=SSL.com C2PA ECC Root CA 2025, O=SSL Corporation, C=US",
  "emailAddress=ca@trufo.ai, CN=Trufo C2PA Root CA (2025, ECC P384), OU=CA Division, O=Trufo Inc., L=New York, ST=New York, C=US",
  "CN=vivo Content Provenance and Authenticity Root CA, O=vivo Mobile Communication Co., Ltd., C=CN",
  "CN=Xiaomi Root CA(EC-P384), O=Xiaomi Inc., L=Beijing, ST=Beijing, C=CN",
  "CN=DigiCert RSA4096 Root for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=DigiCert ECC P384 Root for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=DigiCert RSA4096 L1 Claim Signing ICA for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=DigiCert ECC P384 L1 Claim Signing ICA for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=Adobe Product Issuing CA vault-a-or2.adobe.net cai, O=Adobe Inc, L=San Jose, ST=California, C=US",
  "CN=Irdeto C2PA Root CA G1, O=Irdeto BV, C=NL",
  "emailAddress=ca@tauth.io, CN=Tauth Root CA, OU=CA Division, O=Tauth Labs Inc., L=New York, ST=New York, C=US",
  "CN=HUAWEI C2PA ECC384 Root CA E346, O=Huawei Technologies Co., Ltd., C=CN",
  "CN=Huanyu Trust C2PA EC-384 Root CA, O=Huanyu Trust Ltd, C=CN",
  "CN=Verimago Root CA, O=Verimago LLC, ST=Washington, C=US",
  "CN=Verimago Claim Signing Issuing CA, O=Verimago LLC, ST=Washington, C=US",
  "CN=Snowball ECC P384 Root CA for C2PA G1, O=Snowball Technology Co., Ltd., C=CN",
  "CN=Snowball ECC P384 Claim Signing ICA for C2PA G1, O=Snowball Technology Co., Ltd., C=CN",
  "CN=Encypher C2PA Root CA 2026, OU=CA Division, O=Encypher Corp., L=San Francisco, ST=California, C=US",
  "CN=Encypher C2PA Issuing CA 2026, OU=CA Division, O=Encypher Corp., L=San Francisco, ST=California, C=US",
  "CN=TrustAsia C2PA RSA Root CA, O=TrustAsia Technologies, Inc., C=CN",
  "CN=TrustAsia C2PA ECC Root CA, O=TrustAsia Technologies, Inc., C=CN",
  "CN=RealReel C2PA Root CA, O=Whole Earth Labs LLC, C=US",
  "CN=Castlabs C2PA ECC P-384 Root CA, OU=C2PA Trust Infrastructure, O=Castlabs, L=Berlin, ST=Berlin, C=DE",
  "CN=NETLOCK ECC C2PA Root CA G2, O=NETLOCK Kft., C=HU",
  "CN=NETLOCK ECC C2PA Claim Signing G2 CA 1, O=NETLOCK Kft., C=HU",
  "CN=Samsung C2PA Root CA G1, O=Samsung Electronics Co., Ltd., C=KR",
];

/** The claim signers' certification authorities, as PEM, one certificate after the other. */
export const C2PA_TRUST_LIST = C2PA_CA_PART_1 + C2PA_CA_PART_2;

/** Whose time-stamp certificates these are, for the status pages. */
export const C2PA_TSA_TRUST_LIST_SUBJECTS: readonly string[] = [
  "CN=Google C2PA Core Time-Stamping ICA G3, O=Google LLC, C=US",
  "CN=Google C2PA Pixel Time-Stamping ICA G3, O=Google LLC, C=US",
  "CN=Google C2PA Root CA G3, O=Google LLC, C=US",
  "CN=SSL.com C2PA RSA Root CA 2025, O=SSL Corporation, C=US",
  "CN=SSL.com C2PA ECC Root CA 2025, O=SSL Corporation, C=US",
  "emailAddress=ca@trufo.ai, CN=Trufo C2PA Root CA (2025, ECC P384), OU=CA Division, O=Trufo Inc., L=New York, ST=New York, C=US",
  "CN=DigiCert RSA4096 TSA ICA for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=DigiCert ECC P384 TSA ICA for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=DigiCert ECC P384 Root for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=DigiCert RSA4096 Root for C2PA G1, O=DigiCert, Inc., C=US",
  "CN=Irdeto C2PA Root CA G1, O=Irdeto BV, C=NL",
  "CN=vivo Content Provenance and Authenticity Root CA, O=vivo Mobile Communication Co., Ltd., C=CN",
  "emailAddress=ca@tauth.io, CN=Tauth Root CA, OU=CA Division, O=Tauth Labs Inc., L=New York, ST=New York, C=US",
  "CN=HUAWEI C2PA ECC384 Root CA E346, O=Huawei Technologies Co., Ltd., C=CN",
  "CN=Huanyu Trust C2PA EC-384 Root CA, O=Huanyu Trust Ltd, C=CN",
  "CN=Snowball ECC P384 Root CA for C2PA G1, O=Snowball Technology Co., Ltd., C=CN",
  "CN=Snowball ECC P384 TSA ICA for C2PA G1, O=Snowball Technology Co., Ltd., C=CN",
  "CN=Encypher C2PA Root CA 2026, OU=CA Division, O=Encypher Corp., L=San Francisco, ST=California, C=US",
  "CN=Encypher C2PA TSA Issuing CA 2026, OU=CA Division, O=Encypher Corp., L=San Francisco, ST=California, C=US",
  "CN=TrustAsia C2PA RSA Root CA, O=TrustAsia Technologies, Inc., C=CN",
  "CN=TrustAsia C2PA ECC Root CA, O=TrustAsia Technologies, Inc., C=CN",
  "CN=Castlabs C2PA ECC P-384 Root CA, OU=C2PA Trust Infrastructure, O=Castlabs, L=Berlin, ST=Berlin, C=DE",
  "CN=NETLOCK ECC C2PA TSA G2 CA 1, O=NETLOCK Kft., C=HU",
  "CN=Samsung C2PA Root CA G1, O=Samsung Electronics Co., Ltd., C=KR",
];

/** The time-stamp authorities, as PEM, one certificate after the other. */
export const C2PA_TSA_TRUST_LIST = C2PA_TSA_PART_1 + C2PA_TSA_PART_2;
