/** Mollie in the marketplace (ADR 0205): the platform's account and the organisations' accounts. */
export default {
  org: {
    title: "Mollie",
    about:
      "The platform pays your marketplace share into your own Mollie account. Connect it once: you sign in at Mollie (or sign up there) and allow the platform to route payments to it; Mollie pays out to your bank.",
    aboutAgency:
      "Your organisation sells itself: buyers pay into your own Mollie account, and the platform keeps its commission on the way. Connect it once: you sign in at Mollie (or sign up there) and allow the platform to take payments for you.",
    aboutOwn:
      "Sell with your own Mollie account: buyers pay into it, Mollie pays out to your bank, and the platform takes no fee. Academy issues the invoices in your name. Connect it once: you sign in at Mollie (or sign up there) and allow the platform to take payments for you.",
    klarna: "Klarna is on in my Mollie account",
    klarnaHint:
      "Turn Klarna on in your Mollie dashboard first. Buyers then give their name and billing address for it, which Academy passes on to Mollie and doesn't keep.",
    klarnaSaved: "Saved.",
    subscriptionsHint:
      "To sell course subscriptions with Mollie, connect again: Mollie then asks you to also allow customers, mandates and subscriptions.",
    platformMissing: "The platform hasn't set up Mollie yet.",
    connected: "connected",
    notConnected: "not connected",
    connect: "Connect with Mollie",
    reconnect: "Connect again",
    disconnect: "Disconnect",
    disconnectConfirm:
      "Disconnect your Mollie account? Sales and payouts through Mollie stop until you connect it again.",
    onboarding: {
      "needs-data": "Mollie still needs details from you.",
      "in-review": "Mollie is checking your details.",
      completed: "Mollie has checked your details.",
    },
    paymentsOn: "Takes payments: yes",
    paymentsOff: "Takes payments: not yet",
    settlementsOn: "Pays out to your bank: yes",
    settlementsOff: "Pays out to your bank: not yet",
    checked: "Checked with Mollie on {date}",
    back: {
      done: "Your Mollie account is connected.",
      cancelled: "Connecting was cancelled at Mollie.",
      error: "Connecting didn't work. Please try again.",
      taken: "This Mollie account is connected to another organisation already.",
      inUse: "Your connected Mollie account still runs course purchases, so another account can't take its place yet.",
    },
  },
};
