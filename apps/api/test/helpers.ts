// The API tests' shared helpers, one import path for every test file and script: the helpers live by topic in
// test/helpers/ (the test app and small tools, organisations, platform accounts, what the admin console writes,
// the paired learning app) and this file passes them all on, so `./helpers.js` gives the same names as ever.
export {
  type TestContext,
  rememberServices,
  createTestApp,
  uniqueSlug,
  databaseUrlInZone,
  SESSION_ZONES,
  bearer,
  withPlatformSchema,
  failureCode,
  UNTRUSTED_CERT,
  waitMs,
} from "./helpers/app.js";
export {
  signup,
  signupWith,
  signupToken,
  LEGAL_TEXTS,
  publishOrganisation,
  offerAiToLearners,
  LIVE_APPROVAL,
  approveLive,
  TEST_RELAY_KEY,
  relayNode,
  addUser,
  draftCourse,
} from "./helpers/organisations.js";
export {
  OPERATOR_PASSWORD,
  operatorSession,
  platformAccountSession,
  catalogLearner,
  withSecondStep,
  signedInGet,
  companionHomeOf,
} from "./helpers/accounts.js";
export {
  type ConsoleStandIn,
  consoleStandIn,
  setMarketplace,
  saveSettings,
  platformKnowledgeProvider,
  payoutRuns,
  platformJobRunner,
  type PlatformJobRow,
  runPlatformJob,
} from "./helpers/console.js";
export { pairLearningApp, authHeaders } from "./helpers/learning-app.js";
