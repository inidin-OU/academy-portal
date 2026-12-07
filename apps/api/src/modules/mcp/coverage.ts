import { KIT_EXCLUSIONS } from "./coverage-kits.js";
import { PICTURE_EXCLUSIONS } from "./coverage-pictures.js";

/**
 * Which HTTP routes the MCP server covers (ADR 0175). Every route of the API either has a tool,
 * is listed here as deliberately without one (with the reason), or is still waiting for its tool
 * in `coverage-pending.ts`. A test holds the API to that, so a new route cannot quietly stay out
 * of reach of the assistants.
 */

/** "METHOD /path/{}" with every path parameter's name dropped, so `{id}` and `{courseId}` match. */
export const routeKey = (method: string, path: string) =>
  `${method.toUpperCase()} ${path.replace(/:([A-Za-z0-9_]+)/g, "{}").replace(/\{[^}]+\}/g, "{}")}`;

export interface Exclusion {
  match: RegExp;
  reason: string;
}

/** Routes that never get a tool. Each rule matches route keys ("GET /v1/…/{}"). */
export const NOT_FOR_TOOLS: readonly Exclusion[] = [
  { match: /^GET \/(healthz|readyz|scorm\/healthz)$/, reason: "health checks for the server's monitoring" },
  { match: /^GET \/\.well-known\//, reason: "discovery documents read by OAuth and MCP clients themselves" },
  { match: /^GET \/v1\/(openapi\.json|api-docs)$/, reason: "the API description itself" },
  { match: /^\w+ \/scim\/v2\//, reason: "SCIM is called by the identity provider with its own token" },
  {
    match: /^\w+ \/v1\/(auth|oauth)\//,
    reason: "sign-in, sign-up and OAuth: an assistant never signs in or authorises clients",
  },
  {
    match: /^POST \/v1\/devices\/pairings\/claim$/,
    reason: "the learning app claims a pairing code with its device key (ADR 0363): no assistant pairs devices",
  },
  { match: /^POST \/v1\/accounts(\/confirm)?$/, reason: "creating an account happens in the browser, by the person" },
  {
    match: /^POST \/v1\/accounts\/deletion\/cancel$/,
    reason:
      "taking back the deletion of one's own account is the person's, with the link from their email, in the browser (ADR 0423)",
  },
  {
    match: /^POST \/v1\/me\/data-request$/,
    reason:
      "a data request exercises the person's own GDPR rights: they make it in the portal or in their own learning app, never through an agent; deletion only in the portal (ADR 0249, 0379)",
  },
  {
    match: /^\w+ \/v1\/me\/(rights|consents)(\/|$)/,
    reason:
      "restricting processing, objecting to profiling and giving or withdrawing consents are the person's own rights: they use them in the portal, where they also see whom their data went to, or in their own learning app; an agent's token is refused (ADR 0293, 0379)",
  },
  {
    match: /^\w+ \/v1\/admin\/people\/\{\}\/restriction(\/|$)/,
    reason:
      "the controller's decisions on a person's restriction (exceptions under Art. 18(2) with their reason, lifting after telling the person) are an administrator's, signed in, in Manage → People; the writing routes refuse access tokens (ADR 0297)",
  },
  {
    match: /^(GET|POST) \/v1\/unsubscribe\/\{\}$/,
    reason:
      "the unsubscribe link of a promotional email, opened by the person or their mail program without signing in (ADR 0297)",
  },
  {
    match: /^\w+ \/v1\/me\/privacy-choices(\/|$)/,
    reason:
      "the person's choices about third parties in the browser: a video player allowed at once is their consent, the voice notice and other notices something they read; all are made in the portal or the person's own learning app, and the writing routes refuse agents' tokens (ADR 0292, 0379)",
  },
  {
    match: /^(GET|POST) \/v1\/me\/sensitive-notice$/,
    reason:
      "the notice not to enter sensitive information, which the person reads and confirms once in the portal (welcome wizard or a dialog after sign-in) or in their own learning app; an agent never confirms it for them (ADR 0349, 0379)",
  },
  {
    match: /^GET \/v1\/me\/privacy-notice$/,
    reason:
      "who is responsible for a feature, read by the portal's notices to link the organisation's privacy notice and the platform's (ADR 0312); an assistant reads the organisation's notice with data_for_organisation",
  },
  {
    match: /^(GET|PUT) \/v1\/admin\/organisation\/audience$/,
    reason:
      "whom the organisation serves, only its own people or outsiders too, is its own statement (with the one that it informs its staff itself): the portal's card shows it and a global administrator makes it there; the writing route refuses access tokens (ADR 0485)",
  },
  {
    match: /^PUT \/v1\/admin\/staff-estimate$/,
    reason:
      "showing staff the learning estimate, and confirming it isn't used to evaluate performance, is the organisation's decision as deployer: an administrator or HR makes it in the portal, and the route refuses access tokens (ADR 0328)",
  },
  {
    match: /^POST \/v1\/content-notices$/,
    reason:
      "a notice under the Digital Services Act carries the person's own statement that it is accurate and made in good faith (Art. 16(2)(d)): the person files it in the portal, signed in themselves; the route refuses access tokens, also on the community's report route (ADR 0354)",
  },
  {
    match: /^(GET \/v1\/organisation\/content-notices|POST \/v1\/organisation\/content-notices\/\{\}\/decide)$/,
    reason:
      "the organisation's notices about its content and its decisions on them, with a statement of reasons to the person concerned: a legal decision an administrator takes in Manage → Reported content, signed in; an agent reading reports could be steered into them, and the deciding route refuses access tokens (ADR 0332)",
  },
  {
    match: /^PUT \/v1\/admin\/ai-functions$/,
    reason:
      "switching an AI function that assesses people on or off is the organisation's decision as deployer: an administrator makes it in the portal, and the route refuses access tokens (ADR 0291)",
  },
  {
    match: /^GET \/v1\/me\/speech-recognition$/,
    reason:
      "who turns speech into text, for the notices beside live captions and in the Studio; the organisation's providers are read with the AI provider tools (ADR 0318)",
  },
  { match: /^\w+ \/v1\/(portal|cells)(\/|$)/, reason: "routing between portals and cells, used by the web app" },
  {
    match: /^GET \/v1\/marketplace\/invoices\/\{\}$/,
    reason: "a buyer opens their invoice in the browser by its signed address (ADR 0205)",
  },
  {
    match: /^(POST|DELETE) \/v1\/media-session$|^POST \/v1\/media-passes$|^GET \/scorm\/media-session$/,
    reason:
      "the media cookie of the web app's own browser (ADR 0337): access tokens get none, an assistant reads files with its token",
  },
  {
    match: /^POST \/v1\/admin\/marketplace\/mangopay\/connect$/,
    reason:
      "opening the Mangopay account accepts Mangopay's terms and passes on the legal representative's birthday and nationality: a person does it in the portal (ADR 0205, M10)",
  },
  {
    match: /^GET \/v1\/payments\/mollie\/oauth$/,
    reason: "Mollie's consent screen sends the browser back here with a code (ADR 0205, M9)",
  },
  {
    match: /^PUT \/v1\/admin\/marketplace\/seller\/self-billing$/,
    reason: "agreeing to self-billing is the organisation's consent, given by a person in the portal (ADR 0205)",
  },
  {
    match: /^POST \/v1\/admin\/organisation\/contracts\/\{\}\/accept$/,
    reason:
      "accepting a contract signs it for the organisation: a global administrator does it in the portal (ADR 0257, 0260)",
  },
  {
    match: /^POST \/v1\/admin\/organisation\/exports$|^GET \/v1\/admin\/organisation\/exports\/\{\}\/(download|files)$/,
    reason:
      "the export of all the organisation's data, personal data of every member included: a global administrator asks for it and downloads it, and the files beyond its package one by one, in the portal (ADR 0267, 0276)",
  },
  {
    match: /^(POST|DELETE) \/v1\/admin\/organisation\/switching(\/extend)?$/,
    reason:
      "switching provider ends the organisation's use of the Academy: a global administrator decides it in the portal (ADR 0267)",
  },
  {
    match: /^GET \/v1\/public\/contracts\/\{\}$/,
    reason:
      "the contracts' public text for the sign-up page; organisation_contracts reads them with the organisation filled in (ADR 0260)",
  },
  {
    match: /^GET \/v1\/admin\/organisation\/contracts\/\{\}\/document\.pdf$/,
    reason: "a contract as a PDF to download; organisation_contracts reads its text (ADR 0257, 0260)",
  },
  {
    match: /^\w+ \/v1\/admin\/knowledge-providers(\/|$)/,
    reason:
      "a knowledge provider is set up with its key and the contract's rights in the portal, never through an AI conversation; its test search runs there (ADR 0232)",
  },
  // The organisation's course factory (ADR 0245, 0530): what stays in the course studio.
  ...KIT_EXCLUSIONS,
  { match: /^\w+ \/v1\/mcp$/, reason: "the MCP endpoint itself" },
  {
    match: /^PUT \/v1\/mcp\/uploads\/\{\}$/,
    reason:
      "the upload behind an upload link for a large file: the agent's curl command calls it with the link's own one-time key, made by create_upload_link and closed by finish_upload (ADR 0504)",
  },
  {
    match: /^\w+ \/v1\/admin\/knowledge\/(review-connection|protection)(\/|$)/,
    reason:
      "the review model is set with its key and an administrator's declaration that the server is the organisation's own, and the protection mode is asked for with a legal declaration: a person's steps in the portal, never an agent's (ADR 0482)",
  },
  {
    match:
      /^\w+ \/v1\/(admin\/)?knowledge\/(upload-areas|uploads|kit-topics)(\/|$)|^POST \/v1\/admin\/knowledge\/documents\/\{\}\/copy-protected$/,
    reason:
      "uploaded files are a person's step in the web app (ADR 0400): uploading takes the bytes and the rights the person declares (a human confirmation, never an agent's), and an administrator decides a trainer's upload after reading it; the areas and pickers belong to those pages. So is the rights to a copy-protected PDF an administrator confirms (ADR 0534)",
  },
  {
    match:
      /^\w+ \/v1\/me\/(tokens|two-factor|passkeys|connections|agents|agent-skills|devices|email)(\/|$)|^DELETE \/v1\/me\/account$|^PUT \/v1\/me\/password$|^POST \/v1\/me\/sign-out-everywhere$/,
    reason:
      "the person's own credentials, second factor, linked sign-ins, sign-in address, connected assistants and the skills installed in them before they connect (ADR 0502), paired devices of the learning app (ADR 0363) and account deletion: a token must never widen or remove its own access (the email change refuses access tokens, ADR 0304)",
  },
  {
    match:
      /^\w+ \/v1\/admin\/(access-tokens|scim\/tokens)(\/|$)|^POST \/v1\/admin\/(knowledge\/connectors\/\{\}\/token|hr\/connector)$/,
    reason: "issuing or revoking credentials stays in the portal",
  },
  {
    match:
      /^POST \/v1\/admin\/(ai\/connections|hr\/hook|knowledge\/connectors)$|^PUT \/v1\/admin\/(integrations\/\{\}|hr|sso\/connections\/\{\}\/directory)$/,
    reason:
      "secrets for other systems are entered in the portal, never through an AI conversation: AI provider and integration keys, the HR system's credentials and webhook signing secret, a Google service account key, a knowledge connector's source passwords (tools of routes that take a secret beside other settings leave it out)",
  },
  {
    match: /^PUT \/v1\/users\/\{\}\/password$/,
    reason:
      "an administrator sets someone's start password in the portal: an assistant never sets or learns a password; send_password_reset mails a link",
  },
  {
    match: /^POST \/v1\/teams\/bot\/messages$|^GET \/v1\/teams\/(tab|teams\.js)$/,
    reason:
      "called by Microsoft Teams: the knowledge bot's messages (with a Bot Framework token), and the Teams tab's page and script",
  },
  {
    match: /^\w+ \/v1\/(connector|connector-hooks)\//,
    reason: "called by the local connector and source systems with their own credentials",
  },
  { match: /^\w+ \/v1\/lab-nodes\//, reason: "called by the lab nodes with their own tokens (ADR 0182)" },
  {
    match: /^\w+ \/v1\/admin\/lab-images(\/|$)/,
    reason:
      "an organisation's own lab images (ADR 0493 K5): Dockerfiles its nodes build and run, made and chosen on their page by its administrators only, never through an assistant",
  },
  {
    match: /^(GET|POST) \/git\/\{\}\/\{\}\/(info\/refs|git-upload-pack|git-receive-pack)$/,
    reason:
      "Smart HTTP for git clients with a Git token (ADR 0188); an assistant lists and makes repositories with the git_repo tools",
  },
  {
    match: /^GET \/v1\/git-repos\/\{\}\/bundle$/,
    reason: "a repository's whole history as a binary file to download (ADR 0188)",
  },
  {
    match: /^GET \/v1\/git-repos\/\{\}\/zip$/,
    reason: "a repository's files as a ZIP to download (ADR 0203); git_repo_tree and git_repo_file read them",
  },
  {
    match: /^POST \/v1\/lab-projects\/\{\}\/session\/preview$/,
    reason:
      "a link with a ticket for the browser to open the session's preview (ADR 0186); an assistant reads the project and the session instead",
  },
  { match: /^\w+ \/v1\/hr\/(hooks|oauth)\//, reason: "called by HR systems (webhooks, OAuth return)" },
  { match: /^\w+ \/v1\/slack\/(events|oauth)/, reason: "called by Slack" },
  { match: /^POST \/v1\/integrations\/(heygen|synthesia)\/webhook\//, reason: "called by the avatar vendors" },
  { match: /^POST \/v1\/payments\/stripe\/(webhook|connect-webhook)/, reason: "called by Stripe" },
  {
    match: /^GET \/v1\/ticket-files\/\{\}$/,
    reason: "a link the admin console signs for its team (ADR 0457), not a person's route",
  },
  { match: /^POST \/v1\/payments\/mollie\/webhook\//, reason: "called by Mollie" },
  {
    match: /^POST \/v1\/payments\/mollie\/offer-webhook\//,
    reason: "called by Mollie for course purchases (ADR 0270)",
  },
  { match: /^GET \/v1\/payments\/mangopay\/webhook$/, reason: "called by Mangopay" },
  { match: /^POST \/v1\/payments\/adyen\/(webhook|platform-webhook)$/, reason: "called by Adyen" },
  { match: /^(GET|POST) \/v1\/payments\/viva\/(webhook|isv-webhook)$/, reason: "called by Viva" },
  { match: /^GET \/v1\/payments\/viva\/(return|failed)$/, reason: "the buyer's browser, back from Viva's checkout" },
  {
    match: /^(GET|POST) \/v1\/payments\/viva\/own\/\{\}\/webhook$/,
    reason: "called by Viva for the organisation's own account (ADR 0271)",
  },
  {
    match: /^GET \/v1\/payments\/viva\/own\/\{\}\/(return|failed)$/,
    reason: "the buyer's browser, back from Viva's checkout on the organisation's own account (ADR 0271)",
  },
  {
    match: /^PUT \/v1\/admin\/payments\/viva$/,
    reason:
      "the organisation's own Viva credentials are entered in the portal, never through an AI conversation (ADR 0271)",
  },
  {
    match: /^POST \/v1\/payments\/adyen\/own\/\{\}\/webhook$/,
    reason: "called by Adyen for the organisation's own account, signed with its HMAC key (ADR 0273)",
  },
  {
    match: /^PUT \/v1\/admin\/payments\/adyen$/,
    reason:
      "the organisation's own Adyen credentials are entered in the portal, never through an AI conversation (ADR 0273)",
  },
  {
    match: /^\w+ \/v1\/(integration-api|integration-oauth)\//,
    reason: "the automation API for tools, with machine credentials (ADR 0036)",
  },
  {
    match: /^\w+ \/v1\/(learning-standards\/(?!tools)|lti\/)/,
    reason: "runtime of SCORM, xAPI, cmi5 and LTI content, called by the content itself",
  },
  { match: /^\w+ \/v1\/cmi5\/(launch|sessions\/)/, reason: "cmi5 runtime, called by the content" },
  {
    match: /^GET \/v1\/lab-projects\/\{\}\/states\/\{\}$/,
    reason:
      "a saved lab state as a binary archive for the person's own data export (ADR 0187), downloaded in the browser like a git bundle",
  },
  {
    match: /^POST \/v1\/lms\/(link-code|link-requests\/\{\}\/status)$/,
    reason:
      'the guest\'s browser during a launch from a foreign LMS: a link code, and the page waiting for "is this you?" (ADR 0429)',
  },
  {
    match: /^\w+ \/v1\/me\/lms-link(s|-requests)(\/|$)/,
    reason:
      "linking one's own account to a foreign LMS and answering \"is this you?\" are the person's own, signed in, in the portal: an agent never confirms a sign-in from outside for them (ADR 0429)",
  },
  {
    match: /^POST \/v1\/launch\/redeem$/,
    reason: "the launch page of a foreign LMS redeems its one-time ticket for the session",
  },
  {
    match: /^(GET|PUT) \/v1\/courses\/\{\}\/lms-functions$/,
    reason:
      "what a course opens to people from outside the organisation (a foreign LMS) is set by a trainer in the course's export settings, in the portal (ADR 0429)",
  },
  {
    match: /^GET \/v1\/calendar\/feed\//,
    reason: "calendar subscription read by calendar apps through its secret address",
  },
  ...PICTURE_EXCLUSIONS,
  {
    match: /^GET \/v1\/(course-files|live-files|submission-files)\/\{\}$/,
    reason: "signed download links handed out by other routes",
  },
  {
    match: /^GET \/v1\/companion\/(policy-profile|tool-facts)$/,
    reason:
      "the learning app's signed policy profile and the tools' facts it classifies by (ADR 0384): documents for the app, nothing an assistant reads or acts on",
  },
  {
    match: /^(GET|POST|PUT|DELETE) \/v1\/app\/sync(\/.*)?$/,
    reason:
      "the learning app's sync relay between the person's own devices (ADR 0389): ciphertext only the devices read, nothing an assistant does",
  },
  {
    match: /^(GET \/v1\/app\/push\/vapid|(PUT|DELETE) \/v1\/app\/push)$/,
    reason:
      "a paired device of the learning app registers itself for push wake-ups (ADR 0386): the device's own, nothing an assistant does",
  },
  {
    match: /^GET \/v1\/me\/events$/,
    reason:
      "the learning app's stream of events for the person (ADR 0382): a connection the app keeps open, nothing an assistant reads or acts on",
  },
  {
    match: /^GET \/v1\/companion\/models\/(catalog|catalog-keys|\{\}\/files\/\{\})$/,
    reason:
      "the learning app's local models: a signed catalog and files of gigabytes the app runs on the device, nothing an assistant reads or acts on (ADR 0378)",
  },
  {
    match: /^GET \/v1\/mascot(\/files\/\{\}\/\{\})?$/,
    reason:
      "the operator's mascot for the web app and the learning app: pictures that decorate, nothing an assistant reads or acts on (ADR 0365)",
  },
  {
    match: /^\w+ \/v1\/admin\/organisation\/mascot(\/|$)/,
    reason:
      "the organisation's own mascot: pictures its global administrator uploads with the confirmation that it holds their rights, in the portal, signed in; the changing routes refuse access tokens (ADR 0370)",
  },
  {
    match: /^GET \/v1\/media-proxy\/\{\}$/,
    reason:
      "providers' preview pictures and sounds for the web app's pickers, under addresses other routes hand out; access tokens are refused (ADR 0336, LR4b)",
  },
  {
    match: /^\w+ \/v1\/public\//,
    reason: "pages and sign-up forms for visitors without an account; signed-in tools read the same catalog",
  },
  {
    match: /^GET \/v1\/(realtime|lab-terminal|lab-session-shell|collab\/\{\}|creative\/text\/socket)$|\/typing$/,
    reason:
      "real-time connections (WebSockets) and typing indicators of the web app and the learning app (ADR 0383, 0388)",
  },
  {
    match: /^POST \/v1\/creative\/spaces\/\{\}\/artifacts\/\{\}\/text\/(session|updates)$/,
    reason:
      "co-editing a Creative Space text in real time, in the web app and the learning app (ADR 0388): a ticket for the editor's WebSocket and the editor's binary (Yjs) sync updates; update_creative_work changes a draft's text otherwise",
  },
  { match: /^POST \/v1\/tenants$/, reason: "creating an organisation happens in the browser, by the person" },
  {
    match: /^POST \/v1\/tenants\/confirm$/,
    reason: "the link of the sign-up email, opened by the person in the browser (ADR 0422)",
  },
  { match: /^POST \/v1\/livekit\/webhook$/, reason: "called by the media server" },
  { match: /^PUT \/v1\/scorm\/attempts\/\{\}$/, reason: "SCORM runtime, called by the content" },
  {
    match: /^GET \/scorm\/lab-preview$/,
    reason: "the page the lab's web preview frame loads on the content host; it holds no data",
  },
  {
    match:
      /^POST \/v1\/mentor\/(conversations\/\{\}\/(messages|voice\/stop|voice-agent(\/turns)?|partner-feedback)|speech)$/,
    reason:
      "talking with the built-in AI companion streams its answer or speaks it aloud; an assistant is an AI itself and reads the conversations",
  },
  {
    match:
      /^\w+ \/v1\/(me\/(dictation(\/settings)?|voice-notice|voice\/(realtime-recognition|usage)|pronunciation|recordings\/(settings|\{\}\/audio))|learning-objects\/\{\}\/(questions\/\{\}\/audio|speaking-feedback|recordings))$/,
    reason:
      "the microphone in the browser: dictation into an AI's input field (ADR 0193), real-time recognition sessions and their usage, and pronunciation of what a person said (ADR 0202); an assistant writes its text itself",
  },
  {
    match: /^\w+ \/v1\/me\/read-aloud$/,
    reason:
      "reading the AI's answers aloud to a person listening in the browser (ADR 0197); an assistant reads the text itself",
  },
  {
    match: /^\w+ \/v1\/(me\/age|admin\/people\/\{\}\/age|admin\/minors(\/assessment)?)$/,
    reason:
      "age group and status (ADR 0216) and opening the AI to minors (ADR 0217): a person states their own age, an administrator sets them and confirms the switches in the portal; an assistant must never decide who counts as an adult or what minors may use",
  },
  {
    match: /^\w+ \/v1\/companion\/(languages\/\{\}\/(placement|sessions)|sessions\/\{\}(\/learned)?)$/,
    reason:
      "the language trainer's placement estimate and practice sessions (ADR 0218, 0219): conversations the person has with the companion's partner in its panel; an assistant is an AI itself and doesn't estimate a person's level",
  },
  {
    match: /^POST \/v1\/companion\/(wishes\/\{\}\/placement|placements\/\{\}\/answers)$/,
    reason:
      "a placement for a learning wish runs only when the person starts it in the portal, whose start screen says what the result is for; the routes refuse access tokens (ADR 0301)",
  },
  {
    match: /^PUT \/v1\/companion\/language-evidence$/,
    reason:
      "the person's own choice to have learning evidence recorded, made in the language trainer; an access token can't switch it on (ADR 0301)",
  },
  {
    match: /^(GET|PUT|DELETE) \/v1\/admin\/live-providers(\/\{\}\/\{\})?$/,
    reason:
      "the approval of a live provider (legal basis, data processing agreement, transfer basis) is the organisation's record as controller: an administrator makes it in the portal with their own session; the routes refuse access tokens (ADR 0311)",
  },
  {
    match: /^(GET|POST) \/v1\/admin\/likeness-consents(\/\{\}\/revoke|\/delete-at-provider)?$/,
    reason:
      "the consent of a real person shown as an own avatar or cloned voice: an organisation admin records, reads and revokes it, and deletes the avatar or voice at its provider, in the portal with their own session; the routes refuse access tokens (ADR 0288, 0315)",
  },
  {
    match: /^(GET \/v1\/(me|admin)\/trash|POST \/v1\/trash\/\{\}\/restore|DELETE \/v1\/trash\/\{\})$/,
    reason:
      "the trash: what is in it reaches no assistant, and restoring or deleting for good are the person's or the administrators' own decisions in the portal; the routes refuse access tokens (ADR 0325)",
  },
  {
    match: /^(PUT \/v1\/admin\/keys\/external|DELETE \/v1\/admin\/keys|POST \/v1\/admin\/keys\/passkey-options)$/,
    reason:
      "destroying every data key of the organisation and handing them to another key service are an administrator's, with their own session and, for destroying, the person's own confirmation (its passkey's options too): an agent would hold the organisation's data in its hands, and a key service's token is a secret no tool input may carry; the routes refuse access tokens (rights matrix RM-A4-F01, ADR 0175)",
  },
  {
    match: /^POST \/v1\/integrations\/machine-clients$/,
    reason:
      "a machine client's secret is shown once, to the administrator who makes it, never to an agent (rights matrix RM-A4-F02, ADR 0175)",
  },
  {
    match: /^(GET|POST) \/v1\/admin\/provider-deletions(\/\{\}\/retry)?$/,
    reason:
      "deletions at the AI providers with the organisation's own key: an organisation admin reads and retries them with their own session; the routes refuse access tokens (ADR 0315)",
  },
  {
    match: /^GET \/v1\/me\/contract-acceptances(\/\{\}\/documents\/\{\})?$/,
    reason:
      "the versions of the contract texts the person bought under, read by the person in the portal: the routes refuse access tokens (ADR 0286)",
  },
  {
    match: /^POST \/v1\/vouchers\/preview$/,
    reason:
      "checking a voucher before buying is part of the person's own checkout in the portal, rate-limited per account; the route refuses access tokens (ADR 0286)",
  },
  {
    match: /^POST \/v1\/contracts\/terminate$/,
    reason:
      "a person's own declaration to end a contract, made by the person in the portal, never by a token; premium_cancel ends Pro",
  },
  {
    match: /^POST \/v1\/mentoring\/workspaces\/\{\}\/call(\/decline)?$/,
    reason:
      "calls in a mentoring workspace: starting one rings the other person's open tabs and opens a live room joined with camera and microphone in the browser; declining answers that ringing",
  },
  {
    match: /^POST \/v1\/live-sessions\/\{\}\/(media-token|captions\/audio)$/,
    reason: "joining a live session's audio and video, and streaming audio for captions",
  },
  {
    match: /^GET \/v1\/security\.txt$/,
    reason:
      "the installation's security contact as security.txt, a public file the web app serves at /.well-known/security.txt (ADR 0322)",
  },
  {
    match: /^POST \/v1\/live-sessions\/\{\}\/(join|board|attendance\/heartbeat|recording-state)$/,
    reason:
      "the live room in the browser: entering it with camera and microphone, relayed whiteboard strokes, presence heartbeats and the state of the recorder running in the host's browser",
  },
  {
    match:
      /^POST \/v1\/learning-objects\/\{\}\/(scorm|external\/package|external\/lti)\/launch$|^PUT \/v1\/learning-objects\/\{\}\/watch$/,
    reason:
      "launching SCORM, package and LTI content in the learning player, and the video player's watch reports; the content reports its own results",
  },
  {
    match:
      /^POST \/v1\/(courses\/\{\}\/live-tutor\/sessions|live-tutor\/sessions\/\{\}\/end|presentations\/\{\}\/presenter\/sessions|presenter-sessions\/\{\}\/end)$/,
    reason:
      "streamed AI avatar sessions (the live tutor and the avatar presenter): the browser plays the stream with the session token and ends it",
  },
  {
    match: /^PUT \/v1\/live-sessions\/\{\}\/recording-consent$/,
    reason:
      "a participant's own consent to being recorded in a live session, given or withdrawn by the person in the room or on the session's page after reading what is recorded; the route refuses access tokens (ADR 0309)",
  },
  {
    match: /^GET \/v1\/live-sessions\/\{\}\/recording-consents$/,
    reason:
      "who may be recorded right now, read by the recorder running in the host's browser; nobody else learns who declined (ADR 0309)",
  },
  {
    match:
      /^GET \/v1\/me\/courses\/\{\}\/audio\/\{\}\/(\{\}|download)$|^GET \/v1\/course-audio\/\{\}\/\{\}\/\{\}$|^PUT \/v1\/me\/courses\/\{\}\/audio\/progress$/,
    reason:
      "listening to a course (ADR 0438): an episode's audio streamed by the player in the portal or the learning app, the whole version as a ZIP to keep, and the player's report of how far it was heard; the playlist and transcripts are in my_course_audio",
  },
  {
    match: /^PUT \/v1\/live-sessions\/\{\}\/recording$/,
    reason:
      "a live session's recording is uploaded by the recorder running in the host's browser when the session ends; it is far larger than the about 4 MB a file can have through an assistant",
  },
];

export const exclusionOf = (key: string) => NOT_FOR_TOOLS.find((rule) => rule.match.test(key));
