/** The mail texts in en, part 2 of 2 (the parts in the order the language lists them). */
import type { Lang } from "./types.js";

/** English subjects, messages and action labels for training, plan administration and account events. */
export const EN_2 = {
  training_assigned: {
    subject: (v) => `Required training: ${v.topic ?? ""} by ${v.when ?? ""}`,
    intro: (v) => `${v.organisation} requires you to complete the training “${v.topic ?? ""}” by ${v.when ?? ""}.`,
    button: "Start the training",
    expiry: "We'll remind you before the due date.",
    ignore: "You receive this because you are in a team of your organisation that requires this training.",
  },
  training_suggested: {
    subject: (v) => `Recommended training: ${v.topic ?? ""}`,
    intro: (v) => `${v.organisation} recommends the training “${v.topic ?? ""}” to you. It is optional.`,
    button: "Open the training",
    expiry: "No reminders follow for optional trainings.",
    ignore: "You receive this because you are in a team of your organisation.",
  },
  training_due: {
    subject: (v) => `Reminder: ${v.topic ?? ""} is due on ${v.when ?? ""}`,
    intro: (v) =>
      `Your required training “${v.topic ?? ""}” for ${v.organisation} is due on ${v.when ?? ""}. Please complete it in time.`,
    button: "Continue the training",
    expiry: "Once you have completed the course, the reminders stop.",
    ignore: "You receive this because your organisation requires this training.",
  },
  training_overdue: {
    subject: (v) => `Overdue: ${v.topic ?? ""}`,
    intro: (v) =>
      `Your required training “${v.topic ?? ""}” for ${v.organisation} was due on ${v.when ?? ""}. Please complete it as soon as possible.`,
    button: "Complete the training",
    expiry: "You get this reminder once a week until the training is done.",
    ignore: "You receive this because your organisation requires this training.",
  },
  compliance_digest: {
    subject: (v) => `${v.organisation}: ${v.topic ?? "0"} required trainings are overdue`,
    intro: (v) =>
      `In ${v.organisation}, ${v.topic ?? "0"} required trainings are overdue. The overview shows who still has to do which training.`,
    button: "Open the overview",
    expiry: "You get this overview on Mondays while trainings are overdue.",
    ignore: "You receive it as an administrator of the organisation.",
  },
  premium_started: {
    subject: (v) => `${v.organisation}: your Pro subscription`,
    intro: () => `Thank you for booking Pro. Here is your contract confirmation with what you booked; keep this email.`,
    button: "Open Pro",
    expiry: "You can cancel at any time under My account → Contracts; the terms say how.",
    ignore: "If you didn't book Pro, withdraw with the link above or reply to us.",
  },
  premium_trial_ending: {
    subject: (v) => `${v.organisation}: your free Pro trial ends on ${v.when ?? ""}`,
    intro: (v) =>
      `Your free Pro trial ends on ${v.when ?? ""}. After that it costs ${v.topic ?? ""}. If you don't want to continue, cancel before then; nothing will be charged.`,
    button: "Open Pro",
    expiry: "Cancel under My account → Contracts; the terms say how.",
    ignore: "You get this email because your trial is ending.",
  },
  premium_year_ending: {
    subject: (v) => `${v.organisation}: your first Pro year ends on ${v.when ?? ""}`,
    intro: (v) =>
      `Your first Pro year ends on ${v.when ?? ""}. After that Pro continues monthly at ${v.topic ?? ""}, cancellable at any time to the end of the month. If you don't want to continue, cancel by ${v.when ?? ""}.`,
    button: "Open Pro",
    expiry: "Cancel under My account → Contracts; the terms say how.",
    ignore: "You get this email because your yearly plan's first year is ending.",
  },
  premium_cancelled: {
    subject: (v) => `${v.organisation}: your Pro cancellation`,
    intro: (v) =>
      `We received your cancellation of Pro on ${v.when ?? ""}. Pro ends on ${v.topic ?? ""}; nothing more is charged after that. Until then you can use everything and take the cancellation back on your Pro page.`,
    button: "Open Pro",
    expiry: "Keep this email as confirmation of your cancellation.",
    ignore: "If you didn't cancel, take it back on your Pro page or reply to us.",
  },
  premium_withdrawn: {
    subject: (v) => `${v.organisation}: your withdrawal from Pro`,
    intro: (v) =>
      `We received your withdrawal from the Pro contract on ${v.when ?? ""}. Your subscription has ended.${v.topic ? ` ${v.topic} will be refunded to your payment method within 14 days.` : " Nothing was charged."}`,
    button: "Open Pro",
    expiry: "Keep this email as confirmation of your withdrawal.",
    ignore: "If you didn't withdraw, reply to this email.",
  },
  premium_review: {
    subject: (v) => `${v.organisation}: we received your declaration about Pro`,
    intro: (v) =>
      `We received your declaration about your Pro contract on ${v.when ?? ""}. ${v.topic ?? ""} Our team will check it and get back to you.`,
    button: "Open Pro",
    expiry: "Keep this email as confirmation of receipt.",
    ignore: "If you didn't send this, reply to this email.",
  },
  declaration_received: {
    subject: (v) => `${v.organisation}: we received your declaration`,
    intro: (v) => `We received your declaration about your contract on ${v.when ?? ""}. ${v.topic ?? ""}`,
    button: "Open purchases",
    expiry: "Keep this email as confirmation of receipt.",
    ignore: "If you didn't send this, reply to this email.",
  },
  marketplace_seller_missing: {
    subject: (v) => `${v.organisation}: a marketplace payout is waiting for your seller data`,
    intro: (v) =>
      `${v.organisation} has money from sales through the platform's marketplace, but the payout waits: the seller data the platform needs is not complete yet (or self-billing is not agreed). Fill it in under Sales & payments; the next payout run then includes it.`,
    button: "Open seller data",
    expiry: "You get this when a payout run leaves your organisation out for this reason.",
    ignore: "You receive it as an administrator of the organisation.",
  },
  plan_change_blocked: {
    subject: (v) => `${v.organisation} — Scheduled plan change withdrawn`,
    intro: (v) =>
      `The add-on ${v.topic ?? ""} still needs your current plan. The change scheduled for ${v.when ?? ""} and its associated cancellations have been withdrawn.`,
    button: "Review plan and add-ons",
    expiry: "Choose another date or cancel the add-on before scheduling the change again.",
    ignore: "You receive this as an administrator of the organisation.",
  },
  plan_usage: {
    subject: (v) => `${v.organisation}: ${v.count ?? 0} % of a plan quota reached`,
    intro: (v) =>
      `${v.organisation} has reached ${v.count ?? 0} % of its plan's ${v.topic ?? ""} this month (${v.when ?? ""}). ${(v.count ?? 0) >= 100 ? "Learning goes on; new files, rooms or live participants beyond the quota are refused until you upgrade the plan or free up space." : "Nothing changes yet; at 100 % new files, rooms or live participants beyond the quota are refused."}`,
    button: "Open plan and usage",
    expiry: "You get this once per month and quota at 80 % and at 100 %.",
    ignore: "You receive it as an administrator of the organisation.",
  },
  beta_plan_ending: {
    subject: (v) =>
      v.count !== undefined
        ? `${v.organisation}: your beta plan ends in ${v.count} days`
        : `${v.organisation}: your beta plan ends on ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} tests ${v.topic ?? ""} in our closed beta. The beta ends on ${v.when ?? ""}. Until then you can choose your own plan under Plan, a smaller one too: it replaces the beta plan at once. Without one, ${v.organisation} continues on Free after that date; nothing is lost, and you can book a plan any time.`,
    button: "Choose a plan",
    expiry: "You get this when the beta's end is set or moved, and once more a week before it.",
    ignore: "You receive it as someone who runs your organisation's finances.",
  },
  pro_monthly: {
    subject: (v) => `${v.organisation}: your learning this month`,
    intro: () => `here is your learning at a glance:`,
    button: "Open my insights",
    expiry: "You get this once a month because you switched on the monthly report.",
    ignore: "Switch it off under My insights.",
  },
  account_deletion_scheduled: {
    subject: (v) => `Your ${v.organisation} account will be deleted`,
    intro: (v) =>
      `As you asked, your account on ${v.organisation} is deactivated now: you are signed out everywhere and can't sign in. It will be deleted for good, with everything in it, on ${v.when ?? ""}.`,
    button: "Keep my account",
    expiry: "Until then this link takes the deletion back, once. Afterwards the account can't be restored.",
    ignore: "If you didn't ask to delete your account, open the link and change your password.",
  },
  account_deleted: {
    subject: (v) => `Your ${v.organisation} account was deleted`,
    intro: (v) =>
      `As you asked, your account on ${v.organisation} and everything in it have been deleted. Records your organisations must keep, such as completed required trainings, stay without your name.`,
    button: "Go to the website",
    expiry: "You can create a new account at any time.",
    ignore: "If you didn't delete your account, contact us right away.",
  },
  account_inactive: {
    subject: (v) => `Your ${v.organisation} account will be deleted on ${v.when ?? ""}`,
    intro: (v) =>
      `Nobody has signed in to your account on ${v.organisation} for almost two years. Free accounts that are not used for 24 months are deleted with everything in them. If you don't sign in, we delete yours on ${v.when ?? ""}.`,
    button: "Sign in to keep it",
    expiry:
      "Signing in once is enough: the 24 months start again. Records we must keep by law, such as invoices, are kept for that time.",
    ignore: "If you no longer need the account, you don't need to do anything.",
  },
  account_inactive_erased: {
    subject: (v) => `Your ${v.organisation} account was deleted`,
    intro: (v) =>
      `Nobody signed in to your account on ${v.organisation} for 24 months. As we told you 30 days ago, we have deleted it with everything in it. Records your organisations must keep, such as completed required trainings, stay without your name.`,
    button: "Go to the website",
    expiry: "You can create a new account at any time. Invoices we must keep by law are kept for that time.",
    ignore: "You get this email because the account was registered with this address.",
  },
  passkey_added: {
    subject: (v) => `New passkey for your account at ${v.organisation}`,
    intro: (v) =>
      `A new passkey, “${v.topic ?? ""}”, was just added to your account at ${v.organisation}. With it, you sign in on that device with your fingerprint, face or device PIN.`,
    button: "See your passkeys",
    expiry: "Your other passkeys keep working.",
    ignore: "Wasn't you? Remove the passkey right away under My account → Security and change your password.",
  },
  device_paired: {
    subject: (v) => `New device connected to your account at ${v.organisation}`,
    intro: (v) =>
      `The app Learning Companion on “${v.topic ?? ""}” was just connected to your account at ${v.organisation}. It can now show your courses, messages and appointments on that device.`,
    button: "See your devices",
    expiry: "Your other devices stay connected.",
    ignore: "Wasn't you? Disconnect the device right away under My account → Devices and change your password.",
  },
  email_change_confirm: {
    subject: (v) => `Confirm your new email address at ${v.organisation}`,
    intro: (v) =>
      `You asked to sign in to ${v.organisation} with ${v.topic ?? "this address"} from now on. Confirm it with the button below while you are signed in to your account. Until then your old address stays as it is.`,
    button: "Confirm the address",
    expiry: "The link works once, for 24 hours, and only while you are signed in to the account that asked for it.",
    ignore: "If you didn't ask for this, ignore this email: nothing changes.",
  },
  email_change_taken: {
    subject: (v) => `Someone wanted to use this email address at ${v.organisation}`,
    intro: (v) =>
      `Someone signed in to an account at ${v.organisation} asked to sign in with this address from now on. This address already has an account at ${v.organisation}, so nothing was changed.`,
    button: "Sign in",
    expiry: "If it was you: sign in with this address, or delete that account first and ask again.",
    ignore: "If it wasn't you, you need to do nothing; your account stays as it is.",
  },
  email_change_notice: {
    subject: (v) => `The email address of your account at ${v.organisation} was changed`,
    intro: (v) =>
      `The address you sign in to ${v.organisation} with was just changed to ${v.topic ?? ""}, confirmed from the new address. If this wasn't you, reply to this email or write to us${v.inviter ? ` at ${v.inviter}` : ""} right away: we check that it is you and put your address back.`,
    button: "Write to us",
    expiry:
      "The devices you were signed in on were signed out. From now on you sign in with the new address; this one gets no more emails about the account.",
    ignore: "If it was you, there is nothing more to do.",
  },
  email_changed: {
    subject: (v) => `Your email address at ${v.organisation} changed`,
    intro: (v) =>
      `${v.inviter ?? "An administrator"} changed the email address you sign in to ${v.organisation} with. It is now ${v.topic ?? ""}; your password stays the same.`,
    button: "Sign in",
    expiry: "Devices you were signed in on were signed out.",
    ignore: "If you didn't expect this, contact your organisation's administrators right away.",
  },
  voucher: {
    subject: (v) => `A voucher from ${v.organisation}`,
    intro: (v) =>
      `${v.organisation} gives you a voucher for your next booking. Your code: ${v.topic ?? ""}${v.when ? ` (valid until ${v.when})` : ""}. Enter it when you book; you also find it under My learning.`,
    button: "See the offers",
    expiry: "The voucher is yours alone.",
    ignore: "You get this because you agreed to hear from this organisation. You can withdraw that under My learning.",
  },
  platform_invite: {
    subject: (v) => `You are invited to run ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "An administrator"} added you to the team that runs ${v.organisation}${v.topic ? ` as ${v.topic}` : ""}. Choose a password to sign in.`,
    button: "Choose a password",
    expiry: "The link works once and expires in 24 hours.",
    ignore: "If you weren't expecting this, you can ignore this email: nothing happens without the link.",
  },
  course_sources_changed: {
    subject: (v) => `Sources of “${v.topic ?? ""}” changed`,
    intro: (v) =>
      `Documents that lessons of “${v.topic ?? ""}” at ${v.organisation} were written from have changed or were removed (${v.count ?? 1} ${v.count === 1 ? "lesson" : "lessons"}). Check them, have them drafted again, or confirm they are still current.`,
    button: "Review the course",
    expiry: "The notice closes once every flagged lesson is updated or confirmed.",
    ignore: "You receive this because you look after this course.",
  },
  knowledge_upload_decided: {
    subject: (v) =>
      v.when === "approved"
        ? `Your upload “${v.topic ?? ""}” was approved`
        : v.when === "rejected"
          ? `Your upload “${v.topic ?? ""}” was not approved`
          : `Your upload “${v.topic ?? ""}” was deleted`,
    intro: (v) =>
      v.when === "approved"
        ? `An administrator of ${v.organisation} approved your upload “${v.topic ?? ""}”. It is part of the organisation's knowledge now.`
        : v.when === "rejected"
          ? `An administrator of ${v.organisation} did not approve your upload “${v.topic ?? ""}”. What was read from it has been deleted.`
          : `Nobody at ${v.organisation} decided on your upload “${v.topic ?? ""}” within 30 days, so what was read from it has been deleted. You can upload it again.`,
    button: "See your uploads",
    expiry: "The file itself was deleted right after it was read.",
    ignore: "You receive this because you uploaded this file.",
  },
  knowledge_uploads_waiting: {
    subject: () => "Uploads wait for your decision",
    intro: (v) =>
      `${v.count ?? 1} ${v.count === 1 ? "file" : "files"} that trainers uploaded at ${v.organisation} wait for an administrator. Until one decides, they aren't used; after 30 days they are deleted.`,
    button: "Decide the uploads",
    expiry: "You get this at most once a day while uploads wait.",
    ignore: "You receive this because you administer this organisation.",
  },
  lms_guests_erasure: {
    subject: (v) => `${v.organisation}: people from your learning platform will be deleted`,
    intro: (v) =>
      `Since today, people who open a course of ${v.organisation} from a learning platform (cmi5, LTI) are guests of that course only and are deleted after it. The ${v.count ?? ""} people your learning platforms created in the Academy before, with their progress, are deleted on ${v.when ?? ""}. Their results stay in your learning platform.`,
    button: "Open the Academy",
    expiry: "Nothing needs to be done. People who want to keep their progress can create their own Academy account.",
    ignore: "You get this email because you are an administrator of your organisation in the Academy.",
  },
  lms_link_request: {
    subject: (v) => `${v.organisation}: external request – is this you?`,
    intro: (v) =>
      `Someone opened the course “${v.topic ?? ""}” of ${v.organisation} from a learning platform with the identity you linked to your Academy account. Only if it was you, confirm it in the Academy within five minutes; then the course opens with your own progress. If it wasn't you, choose “No”: the link is blocked.`,
    button: "Answer in the Academy",
    expiry: "Without an answer, the course opens as a guest.",
    ignore: "You get this email because you linked a learning platform to your Academy account.",
  },
  submission_graded: {
    subject: (v) =>
      v.when === "passed"
        ? `Your submission “${v.topic ?? ""}” passed`
        : v.when === "failed"
          ? `Your submission “${v.topic ?? ""}” did not pass`
          : `Your submission “${v.topic ?? ""}” was returned`,
    intro: (v) =>
      v.when === "passed"
        ? `A trainer at ${v.organisation} graded your submission for “${v.topic ?? ""}”: passed.`
        : v.when === "failed"
          ? `A trainer at ${v.organisation} graded your submission for “${v.topic ?? ""}”: not passed. You can hand it in again in the lesson.`
          : `A trainer at ${v.organisation} returned your submission for “${v.topic ?? ""}” and asks for changes. You can hand it in again in the lesson.`,
    button: "Open the lesson",
    expiry: "The feedback is in the lesson, not in this email.",
    ignore: "You can switch these emails off under My account → Notifications & calendar.",
  },
  cancelled: {
    subject: (v) => `Cancelled: ${v.topic ?? ""}`,
    intro: (v) => `“${v.topic ?? ""}” with ${v.organisation} on ${v.when ?? ""} has been cancelled.`,
    button: "See the sessions",
    expiry: "If you paid for it, the organisation refunds the payment.",
    ignore: "You get this email because you were registered.",
  },
  organisation_confirm: {
    subject: (v) => `Confirm your email to set up ${v.organisation}`,
    intro: (v) =>
      `You asked to set up ${v.organisation} on the Academy. Confirm your email address: the organisation, its administrator account and your sign-in are made only then.`,
    button: "Confirm and set up the organisation",
    expiry: "The link works once and expires in 24 hours. Without it, nothing is set up.",
    ignore: "If you didn't ask for this, you can ignore this email: nothing happens without the link.",
  },
  welcome: {
    subject: (v) => `Confirm your email for ${v.organisation}`,
    intro: (v) =>
      `Welcome to ${v.organisation}! Confirm your email address and choose a password, then you can find courses and start learning.`,
    button: "Confirm and choose a password",
    expiry: "The link works once and expires in 24 hours.",
    ignore: "If you didn't sign up, you can ignore this email: nothing happens without the link.",
  },
} satisfies Partial<Lang>;
