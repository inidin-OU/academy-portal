/** Viva.com in the marketplace (ADR 0205): the platform's accounts (English only, as the platform area) and the organisations' accounts. */
export default {
  org: {
    title: "Viva",
    about:
      "The platform pays your marketplace share through Viva: a payout run transfers it to your account at Viva, which pays it on to your bank account. Open your account at Viva once: Academy starts it from your seller data, and you complete it on Viva's page, where Viva verifies your organisation.",
    aboutAgency:
      "Your organisation sells itself: buyers pay you through Viva, and Viva withholds the platform's commission from each payment and passes it on to the platform. Open your merchant account at Viva once, through the platform's invitation; Viva verifies your organisation there.",
    platformMissing: "The platform hasn't set up Viva for this yet.",
    connected: "opened",
    notConnected: "not opened",
    kindMismatch:
      "This Viva account was opened for the other sale model. Remove it from Academy with “Forget the account”, then open the account again.",
    sellerMissing: "Viva needs your seller data first: {fields}. Enter it under Seller data.",
    start: "Open the account at Viva",
    continue: "Continue at Viva",
    verifiedOn: "Verified by Viva: yes",
    verifiedOff: "Verified by Viva: not yet",
    paymentsOn: "Takes payments: yes",
    paymentsOff: "Takes payments: not yet",
    demo: "Viva's demo: its invitation page doesn't work there. Sign up in the demo and enter the connected account id {id}.",
    checked: "Checked with Viva on {date}",
    ready: "Ready: your share is paid out through Viva.",
    readyAgency: "Ready: buyers pay you through Viva.",
    back: "Back from Viva. The state below is read from Viva again.",
    disconnect: "Forget the account",
    disconnectConfirm:
      "Forget your Viva account in Academy? Sales and payouts through Viva stop until it is opened again. The account and its balance stay at Viva.",
  },
  /** The organisation's own Viva merchant account, outside the marketplace (ADR 0271). */
  own: {
    title: "Viva (your own account)",
    about:
      "Sell with your own Viva merchant account: buyers pay you directly, the platform takes no fee, and Academy issues the invoices in your name. Enter your account's credentials once; Academy checks them with Viva and sets up its payment source in your account. Course bundles, subscriptions and payment on invoice aren't offered with Viva.",
    notConnected: "not connected",
    notReady: "not ready yet",
    ready: "ready",
    demo: "Viva demo",
    merchant: "Merchant ID: {id}",
    client: "Smart Checkout client: {id} (secret {hint})",
    sourceOn: "Payment source in your Viva account: set up",
    sourceOff: "Payment source in your Viva account: not set up yet",
    checked: "Checked with Viva on {date}",
    webhookTitle: "Webhook in your Viva dashboard",
    webhookHow:
      "In your Viva dashboard, under Settings → API Access → Webhooks, create a webhook with this address for each of these events: {events}. Viva checks the address when you save it.",
    webhookUrl: "Webhook address",
    webhookChecked: "Viva checked the address on {date}.",
    webhookWaiting: "Viva hasn't checked the address yet. Until it has, you can't sell with Viva.",
    webhookRefresh: "Reload",
    klarna: "Klarna is on in my Viva account",
    klarnaHint: "Turn Klarna on at Viva first. Buyers then see it on Viva's payment page.",
    credentialsHint:
      "You find these in your Viva dashboard under Settings → API Access. They are stored encrypted and only ever entered here.",
    merchantId: "Merchant ID",
    apiKey: "API key",
    clientId: "Smart Checkout client ID",
    clientSecret: "Smart Checkout client secret",
    useDemo: "This is an account in Viva's demo (for trying it out)",
    save: "Check and save",
    cancel: "Cancel",
    change: "Change credentials",
    connect: "Enter credentials",
    disconnect: "Forget the account",
    disconnectConfirm:
      "Remove your own Viva account from Academy? This deletes its credentials in Academy, and new purchases are paid through Stripe again. The account itself stays at Viva. Refunds you make there afterwards no longer reach Academy.",
  },
};
