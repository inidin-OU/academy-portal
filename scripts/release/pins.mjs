// Pins the builds and the servers share (the portal's ADR 0441): corepack from npm at this version,
// since Node 26 ships none (it left Node with 25). The CI workflows, the Dockerfiles and install.sh
// install the same one (apps/api/test/node-version.test.ts). It was scripts/release/pack.mjs's, which
// went with the release artifacts (ADR 0444 replaced ADR 0427's packages).
export const COREPACK = "0.36.0";
