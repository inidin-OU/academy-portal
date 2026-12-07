/** The public contact form (/contact), data requests (/data-request) and Global Privacy Control. */
export default {
  links: {
    contact: "Contact",
    dataRequest: "Your data",
  },
  form: {
    name: "Your name",
    email: "Email address",
    optional: "optional",
    website: "Website",
    sending: "Sending…",
    rateLimit: "Too many attempts. Please try again in an hour.",
    invalid: "Please check your entries.",
    error: "That didn’t work. Please try again in a moment.",
    privacyNotice: "We use your details only to answer you. More in our {privacyLink}.",
    privacyLink: "privacy policy",
  },
  contact: {
    badge: "Contact",
    title: "Write to us.",
    intro:
      "A question about {product}, a demo for your organisation, or something else? We read every message and answer by email.",
    topics: {
      general: "General question",
      organisations: "{product} for my organisation",
      press: "Press",
      other: "Something else",
    },
    message: "Your message",
    supportHint: "Signed in? Under Help you can open a support ticket, and you can follow its answers there.",
    privacyHint: "Is it about the data we hold on you? Use the {dataRequestLink}.",
    dataRequestLink: "data request",
    response: "We usually answer within two working days.",
    successTitle: "Thank you, your message is with us.",
    success: "We’ll answer you by email. You’ll receive a short confirmation in a moment.",
    direct: "You can also write to us directly at {email}.",
  },
  dataRequest: {
    badge: "Your data",
    title: "Ask about the data we hold on you.",
    intro:
      "You can find out which personal data we hold on you, get a copy, have it corrected or deleted, restrict its use or object to it. We answer within one month.",
    kind: "What would you like?",
    kinds: {
      access: "Find out which data you hold on me",
      portability: "A copy of my data in a machine-readable format",
      correction: "Correct wrong or incomplete data",
      deletion: "Delete my data",
      restriction: "Restrict the use of my data",
      objection: "Object to the use of my data",
      optOut: "Don’t sell or share my data",
      other: "Another question about my data",
    },
    details: "Details {optional}",
    detailsHint: "For example the period, the organisation or what should be corrected.",
    emailHint: "Use the address your account or our correspondence is under. We send a confirmation link there.",
    submit: "Send request",
    successTitle: "Please confirm your request.",
    success: "We’ve sent a link to {email}. Your request counts once you open it. The link is valid for seven days.",
    successHint: "No email? Check your spam folder. Nothing arrives if the address is mistyped.",
    confirming: "Confirming your request…",
    confirmedTitle: "Thank you, your request is confirmed.",
    confirmed: "We answer within one month and send you a confirmation by email now.",
    invalidLink: "This link is not valid or has expired. Please send the request again.",
    newRequest: "New request",
    accountHint:
      "Have an account? Sign in and ask under {accountLink}: no confirmation mail needed, and you can download your data there straight away.",
    accountLink: "My account → My data",
  },
  account: {
    title: "Ask about your data",
    hint: "Ask which data we hold on you, or for a copy, a correction or deletion. We answer within one month by email to {email}.",
    requestFor: "Request for {name} ({email})",
    sent: "Your request is with us (number {id}). We answer within one month and have sent you a confirmation by email.",
    another: "Another request",
  },
  gpc: {
    detected:
      "Your browser sends Global Privacy Control. We honour it: we treat it as your objection to any sale or sharing of your personal data.",
    always:
      "We don’t sell personal data, don’t share it for advertising and use no tracking. Global Privacy Control is honoured on every page of {product}.",
  },
};
