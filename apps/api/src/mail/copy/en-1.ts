/** The mail texts in en, part 1 of 2 (the parts in the order the language lists them). */
import { purposeName, statementActionName, supportActionName, supportAdminActionName } from "./names.js";
import type { Lang } from "./types.js";

export const EN_1 = {
  rights_exception: {
    subject: (v) => `${v.organisation} continues one processing of your data`,
    intro: (v) =>
      `You restricted the processing of your data. ${v.organisation} has recorded an exception for ${purposeName("en", v.topic)}: this processing goes on despite the restriction (Art. 18(2) GDPR). The reason it gives:`,
    button: "See my data",
    expiry: "Everything else your restriction covers stays restricted.",
    ignore:
      "You get this email because you restricted the processing of your data. If you disagree, tell them, for example in a support ticket.",
  },
  rights_lift_announced: {
    subject: (v) => `${v.organisation} will lift the restriction of your data on ${v.when ?? ""}`,
    intro: (v) =>
      `You restricted the processing of your data. ${v.organisation} has reviewed your request and will lift the restriction on ${v.when ?? ""}, for the processing it is responsible for (Art. 18(3) GDPR). The reason it gives:`,
    button: "See my data",
    expiry:
      "Until then the restriction stays as it is. If you disagree, tell them before that date; you can also change or lift your restriction yourself under My account → My data.",
    ignore: "You get this email because the law requires telling you before a restriction is lifted.",
  },
  notice_received: {
    subject: (v) => `Your report #${v.count ?? ""}: received`,
    intro: (v) =>
      `We received your report about “${v.topic ?? ""}” on ${v.when ?? ""}. ${v.organisation} looks at it and tells you what it decided.`,
    button: "Open the Academy",
    expiry: "Please keep the number: it names your report if you write to us about it.",
    ignore: "You get this email because you reported content. If you didn't, you can ignore it.",
  },
  notice_decided: {
    subject: (v) => `Your report #${v.count ?? ""}: decision`,
    intro: (v) => `${v.organisation} has decided on your report about “${v.topic ?? ""}” (${v.when ?? ""}).`,
    button: "Ask for a review",
    expiry: "Quote the number when you write to us about it.",
    ignore: "You get this email because you reported content.",
  },
  statement_of_reasons: {
    subject: (v) => `${v.organisation}: a decision about “${v.topic ?? ""}”`,
    intro: (v) =>
      `${v.organisation} has ${statementActionName("en", v.inviter)} (${v.when ?? ""}). These are the reasons (Art. 17 of the Digital Services Act):`,
    button: "Ask for a review",
    expiry: "Keep this statement for your records.",
    ignore: "You get this email because the decision concerns you or your content.",
  },
  notice_to_organisation: {
    subject: (v) => `${v.organisation}: new report about content`,
    intro: (v) =>
      `Someone reported content of ${v.organisation} on ${v.when ?? ""}. Please look at it in the Academy and decide what happens to it. If it is still open after ${v.count ?? ""} days, the platform's team decides it.`,
    button: "See reported content",
    expiry: "For privacy, this email leaves out the details; you see them in the Academy after you sign in.",
    ignore: "You get this email because you are an administrator of your organisation in the Academy.",
  },
  support_action: {
    subject: (v) => `${v.organisation}: our support team ${supportActionName("en", v.topic)}`,
    intro: (v) =>
      `The platform's support team ${supportActionName("en", v.topic)} on ${v.when ?? ""} (your account at ${v.organisation}). We tell you about every such change, so that you notice one you didn't ask for.`,
    button: "Report it, if it wasn't you",
    expiry: "If you asked for it, nothing more is needed.",
    ignore:
      "If you didn't ask for it, tell us right away with the button above (sign in, change your password, set up your second step again). If you can't sign in, use the contact form on our website.",
  },
  support_action_admins: {
    subject: (v) => `${v.organisation}: the platform's support acted on a member's account`,
    intro: (v) =>
      `On ${v.when ?? ""} the platform's support team acted on the account of ${v.inviter ?? ""} in ${v.organisation}: ${supportAdminActionName("en", v.topic)}. Your organisation decides about its people; we tell its global administrators about every such step.`,
    button: "Open the audit log",
    expiry: "The audit log of your organisation keeps the step with its reference.",
    ignore:
      "You get this email because you are a global administrator of your organisation. If nobody in your organisation asked for it, answer the ticket or open a complaint right away.",
  },
  unsubscribe: {
    line: "You get this email because you agreed to it. To stop it, unsubscribe with one click, without signing in:",
    link: "Unsubscribe",
  },
  companion_news: {
    subject: () => "Your learning companion has something new for you",
    intro: () =>
      "Your learning companion has something new for you. Open it to see what; for your privacy this email does not say.",
    button: "Open the companion",
    expiry: "You get at most one such email a day.",
    ignore: "You can turn these emails off under “What the companion knows about me”.",
  },
  hr_sync_failed: {
    subject: () => "HR synchronisation needs attention",
    intro: () =>
      "The HR synchronisation could not safely finish. The failed snapshot was not applied. Check the run log in Administration and create a new preview if requested.",
    button: "Open HR settings",
    expiry: "You receive at most one alert per day until a run succeeds.",
    ignore: "You receive this as an administrator of the organisation.",
  },
  purchase_confirmed: {
    subject: (v) => `Your purchase: ${v.topic ?? ""}`,
    intro: (v) =>
      `Thank you: you bought “${v.topic ?? ""}” from ${v.organisation}. This email confirms your purchase; please keep it.`,
    button: "Open it",
    expiry: "Your invoices and receipts are under Purchases & invoices.",
    ignore: "You get this email because you made this purchase.",
  },
  contract_new_version: {
    subject: (v) => `New version: ${v.topic ?? ""}`,
    intro: (v) =>
      `The ${v.topic ?? ""} between ${v.organisation} and us has a new version. It takes effect on ${v.when ?? ""}. Please read it and accept it under Organisation → Contracts.`,
    button: "Open the contracts",
    expiry: "Until it takes effect you may terminate instead (Terms for Organisations § 14).",
    ignore: "You get this email as a global administrator of the organisation.",
  },
  contract_to_accept: {
    subject: (v) => `Please accept: ${v.topic ?? ""}`,
    intro: (v) =>
      `${v.organisation} uses the Academy under the ${v.topic ?? ""}. A global administrator accepts it under Organisation → Contracts.`,
    button: "Open the contracts",
    expiry: "Selling through the marketplace needs the Terms for Organisations accepted.",
    ignore: "You get this email as a global administrator of the organisation.",
  },
  restriction_notice: {
    subject: (v) => `A decision about ${v.organisation}: ${v.topic ?? ""}`,
    intro: (v) =>
      `We have taken a decision about ${v.organisation}: ${v.topic ?? ""}, from ${v.when ?? ""}. These are our reasons:`,
    button: "Respond or complain",
    expiry: "You can clarify the facts and complain about the decision; we answer within 14 days.",
    ignore: "You get this email as a global administrator of the organisation (Terms for Organisations § 12).",
  },
  restriction_lifted: {
    subject: (v) => `Lifted: ${v.topic ?? ""}`,
    intro: (v) => `We have lifted our decision about ${v.organisation}: ${v.topic ?? ""}.`,
    button: "Open the contracts",
    expiry: "Nothing else changes.",
    ignore: "You get this email as a global administrator of the organisation.",
  },
  mascot_block_lifted: {
    subject: (v) => `Block lifted: ${v.topic ?? ""}`,
    intro: (v) =>
      `We have lifted our block on the mascot of ${v.organisation}: ${v.topic ?? ""}. Your organisation's people see it again as you set it up.`,
    button: "Open the mascot",
    expiry: "Nothing else changes.",
    ignore: "You get this email as a global administrator of the organisation.",
  },
  organisation_erasure_notice: {
    subject: (v) => `${v.organisation} will be erased on ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} has left the Academy and the time to retrieve its data is over. On ${v.when ?? ""} we erase the organisation with all its data: its members' accounts in it, courses, media, records and settings. AI videos the Academy made at HeyGen or Synthesia, and the LiveAvatar contexts, are deleted there as far as their API allows.`,
    button: "Export the data now",
    expiry:
      "Until then you can still sign in and export everything under Organisation → Contracts. Invoices and payment records the law requires us to keep are kept for that time.",
    ignore: "You get this email as a global administrator of the organisation (Terms for Organisations § 11 and § 16).",
  },
  marketplace_terms_changed: {
    subject: (v) => `${v.organisation}: the marketplace terms change on ${v.when ?? ""}`,
    intro: (v) =>
      `The terms for selling through the platform's marketplace change for ${v.organisation}. The change takes effect on ${v.when ?? ""} and applies to sales made from then on. What changes:`,
    button: "Open sales and payments",
    expiry:
      "Until then you may stop selling through the marketplace, or terminate the Terms for Organisations with effect from the change (§ 14).",
    ignore: "You get this email as a global administrator of the organisation.",
  },
  marketplace_terms_withdrawn: {
    subject: (v) => `${v.organisation}: the announced change of the marketplace terms is withdrawn`,
    intro: (v) =>
      `The change of the marketplace terms we announced for ${v.organisation}, to take effect on ${v.when ?? ""}, will not happen. Your terms stay as they are.`,
    button: "Open sales and payments",
    expiry: "Nothing changes for your sales.",
    ignore: "You get this email as a global administrator of the organisation.",
  },
  organisation_erased: {
    subject: (v) => `${v.organisation} has been erased`,
    intro: (v) =>
      `We have erased ${v.organisation} from the Academy on ${v.when ?? ""}, with its data, files and its members' accounts in it.`,
    button: "Open the Academy",
    expiry:
      "Invoices and payment records the law requires us to keep are kept for that time. What HeyGen or Synthesia could not delete through their API stays in your account there until you delete it.",
    ignore:
      "You get this email as a former global administrator of the organisation; this confirms the erasure (Terms for Organisations § 11(3)).",
  },
  export_ready: {
    subject: (v) => `Your export of ${v.organisation} is ready`,
    intro: (v) =>
      `The export of all of ${v.organisation}'s data in the Academy is ready to download. It stays available until ${v.when ?? ""}.`,
    button: "Download the export",
    expiry: "Keep it safe: it holds personal data of your members.",
    ignore: "You get this email because you asked for the export.",
  },
  maintenance_announced: {
    subject: (v) => `Planned maintenance of the Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `On ${v.when ?? ""} we maintain the Academy. During this time it is not available: you can't sign in, and everyone signed in is signed out automatically when the maintenance begins.`,
    button: "Open the Academy",
    expiry: "We'll write to you if the time changes. If we finish earlier, you can sign in again right away.",
    ignore:
      "You get this email because you have an account in the Academy. Notices about the operation of the service reach you whatever your notification settings.",
  },
  maintenance_changed: {
    subject: (v) => `New time for the Academy's maintenance: ${v.when ?? ""}`,
    intro: (v) =>
      `We have moved the maintenance of the Academy we told you about. It now takes place on ${v.when ?? ""}. During this time the Academy is not available, and everyone signed in is signed out automatically when it begins.`,
    button: "Open the Academy",
    expiry: "We'll write to you if the time changes. If we finish earlier, you can sign in again right away.",
    ignore:
      "You get this email because you have an account in the Academy. Notices about the operation of the service reach you whatever your notification settings.",
  },
  maintenance_cancelled: {
    subject: () => "Maintenance of the Academy cancelled",
    intro: (v) =>
      `The maintenance of the Academy planned for ${v.when ?? ""} does not take place. You can use the Academy as usual.`,
    button: "Open the Academy",
    expiry: "Nothing else changes.",
    ignore:
      "You get this email because you have an account in the Academy. Notices about the operation of the service reach you whatever your notification settings.",
  },
  maintenance_live_affected: {
    subject: (v) => `Your live session and the Academy's maintenance: ${v.when ?? ""}`,
    intro: (v) =>
      `The Academy is under maintenance on ${v.when ?? ""}. These live sessions you take part in fall into that time, and their live room isn't available then:`,
    button: "Open the Academy",
    expiry: "We'll write to you again if the time of the maintenance changes.",
    ignore:
      "You get this email because you host or present these sessions or are registered for them. Notices about the operation of the service reach you whatever your notification settings.",
  },
  maintenance: {
    save: (start) =>
      `Please save your work in time and sign out before ${start}. Whatever isn't saved when the maintenance begins (an open text in the editor, an answer in a test, a conversation under way) is lost.`,
    courses: "Courses being generated pause and go on by themselves afterwards; new ones start after the maintenance.",
    lab: "The state of your lab environment is saved when the maintenance begins.",
    live: "Live sessions and live appointments in this time don't take place.",
    liveHost:
      "You host or present at least one of them: please move it to another time or cancel it, so its participants know in time. The Academy tells them when you do.",
    liveGuest:
      "Whether a session moves is up to its host; the Academy lets you know when it does. Until then, please plan around the maintenance.",
    payments: "Payments aren't possible in this time.",
    note: (n) => `From the Academy team: ${n}`,
  },
  hello: (n) => `Hello ${n},`,
  fallback: "If the button doesn't work, copy this link into your browser:",
  replyByMail: "Reply to this email to answer on the ticket; write above the quoted text.",
  calendar: {
    attached: "The calendar entry is attached; your calendar updates it when something changes.",
    outlook: "The appointment is in your Outlook calendar.",
    removed: "The attached calendar file removes the appointment from your calendar.",
    removed_outlook: "The appointment has been removed from your Outlook calendar.",
  },
  rescheduled: {
    subject: (v) => `Changed: ${v.topic ?? ""}`,
    intro: (v) => `“${v.topic ?? ""}” with ${v.organisation} has changed. It now takes place on ${v.when ?? ""}.`,
    button: "Open the session",
    expiry: "Your registration stays as it is.",
    ignore: "You get this email because you are registered.",
  },
  mentoring_booked: {
    subject: (v) => `Mentoring booked: ${v.when ?? ""}`,
    intro: (v) =>
      `A mentoring appointment with ${v.inviter ?? ""} is booked for ${v.when ?? ""}${v.topic ? `: “${v.topic}”` : "."}`,
    button: "Open the mentoring",
    expiry: "At the start time the link takes you into the call.",
    ignore: "Can't make it? Cancel the appointment in the mentoring workspace.",
  },
  mentoring_cancelled: {
    subject: (v) => `Mentoring cancelled: ${v.when ?? ""}`,
    intro: (v) => `The mentoring appointment with ${v.inviter ?? ""} on ${v.when ?? ""} has been cancelled.`,
    button: "Open the mentoring",
    expiry: "You can book a new appointment in the workspace.",
    ignore: "You get this email because the appointment was yours.",
  },
  magic: {
    subject: (v) => `Your sign-in link for ${v.organisation}`,
    intro: (v) => `Click the button below to sign in to ${v.organisation}. No password needed.`,
    button: "Sign in",
    expiry: "The link works once and expires in 15 minutes.",
    ignore: "If you didn't ask for this, you can ignore this email.",
  },
  reset: {
    subject: () => "Choose a new password",
    intro: (v) => `Someone (hopefully you) asked to reset your password for ${v.organisation}.`,
    button: "Choose a new password",
    expiry: "The link works once and expires in 1 hour.",
    ignore: "If you didn't ask for this, ignore this email: your password stays the same.",
  },
  invite: {
    subject: (v) => `You're invited to ${v.organisation}`,
    intro: (v) => `${v.inviter ?? "Your organisation"} invited you to learn with ${v.organisation} on Academy.`,
    button: "Accept invitation",
    expiry: "The invitation is valid for 7 days.",
    ignore: "If you weren't expecting this, you can ignore this email.",
  },
  message: {
    subject: (v) => `New message from ${v.inviter ?? v.organisation}`,
    intro: (v) => `${v.inviter ?? "Someone"} wrote to you on ${v.organisation}${v.topic ? `: “${v.topic}”` : "."}`,
    button: "Read message",
    expiry: "Please reply in Academy: answers to this email don't arrive.",
    ignore: "You get one email per conversation until you have read it.",
  },
  registered: {
    subject: (v) => `You're registered: ${v.topic ?? ""}`,
    intro: (v) => `You're registered for “${v.topic ?? ""}” with ${v.organisation} on ${v.when ?? ""}.`,
    button: "Open the session",
    expiry: "From the start time the link takes you into the session; before that, to its waiting page.",
    ignore: "Can't make it? Cancel your registration on the session page.",
  },
  sso_expiry: {
    subject: (v) => `Company sign-in of ${v.organisation}: the client secret expires on ${v.when ?? ""}`,
    intro: (v) =>
      `The client secret of the company sign-in “${v.topic ?? ""}” for ${v.organisation} expires on ${v.when ?? ""}. After that your staff can no longer sign in with their company account. Create a new secret in your app registration and enter it under Admin → Sign-in.`,
    button: "Open sign-in settings",
    expiry: "You get this reminder once per secret.",
    ignore: "You receive it as an administrator of the organisation.",
  },
  webhook_paused: {
    subject: (v) => `${v.organisation}: a webhook was paused`,
    intro: (v) =>
      `Deliveries to the webhook ${v.topic ?? ""} of ${v.organisation} failed for three days, so the platform paused it. Nothing more is queued for it. Check the receiving server, then switch the webhook on again under Admin → Integrations → Webhooks; you can send failed deliveries again there.`,
    button: "Open webhooks",
    expiry: "You get this once each time it is paused.",
    ignore: "You receive it as an administrator of the organisation.",
  },
} satisfies Partial<Lang>;
