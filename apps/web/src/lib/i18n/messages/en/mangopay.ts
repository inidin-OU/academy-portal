/** Mangopay in the marketplace (ADR 0205): the platform's account and the organisations' accounts. */
export default {
  org: {
    title: "Mangopay",
    about:
      "The platform pays your marketplace share through Mangopay into your bank account. Open your account at Mangopay once: you authenticate there, Mangopay verifies your organisation, and you confirm your bank account.",
    aboutAgency:
      "Your organisation sells itself: buyers pay through Mangopay, the platform keeps its commission, and your share goes to your bank account. Open your account at Mangopay once: you authenticate there, Mangopay verifies your organisation, and you confirm your bank account.",
    platformMissing: "The platform hasn't set up Mangopay yet.",
    connected: "opened",
    notConnected: "not opened",
    sellerMissing: "Mangopay needs your seller data first: {fields}. Enter it under Seller data.",
    form: {
      title: "Open the account at Mangopay",
      intro:
        "Mangopay opens the account for your organisation with your seller data and its legal representative. The representative's details go to Mangopay only; Academy doesn't keep them. Opening it accepts Mangopay's terms.",
      type: "Kind of organisation",
      types: {
        BUSINESS: "Company",
        ORGANIZATION: "Association or foundation",
        SOLETRADER: "Sole trader",
        PARTNERSHIP: "Partnership",
      },
      firstName: "Representative's first name",
      lastName: "Representative's last name",
      email: "Representative's email",
      birthday: "Date of birth",
      nationality: "Nationality (two letters, e.g. DE)",
      residence: "Country of residence (two letters)",
      submit: "Open the account and authenticate",
    },
    steps: {
      authenticate: "Authenticate at Mangopay",
      verify: "Have the organisation verified",
      recipient: "Confirm the bank account",
    },
    stepsAbout: {
      authenticate: "The representative confirms their identity at Mangopay (the link lasts ten minutes).",
      verify: "Mangopay checks the organisation and its documents on its own pages; this can take a few days.",
      recipient: "The IBAN from your seller data becomes the account Mangopay pays out to; you confirm it at Mangopay.",
    },
    user: { ACTIVE: "Authenticated: yes", PENDING_USER_ACTION: "Authenticated: not yet" },
    verifiedOn: "Verified: yes",
    verifiedOff: "Verified: not yet",
    verification: "Verification: {status}",
    recipientOn: "Bank account confirmed: yes",
    recipientOff: "Bank account confirmed: not yet",
    ready: "Ready: payments and payouts go through Mangopay.",
    checked: "Checked with Mangopay on {date}",
    back: "Back from Mangopay. The state below is read from Mangopay again.",
    disconnect: "Forget the account",
    disconnectConfirm:
      "Forget your Mangopay account in Academy? Sales and payouts through Mangopay stop until it is opened again. The account and what is in its wallet stay at Mangopay.",
  },
};
