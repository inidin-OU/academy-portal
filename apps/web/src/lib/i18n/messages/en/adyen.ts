/** Adyen for Platforms in the marketplace (ADR 0205): the platform's account (English only, as the platform area) and the organisations' account holders. */
export default {
  org: {
    title: "Adyen",
    about:
      "The platform pays your marketplace share through Adyen into your bank account. Open your account at Adyen once: Academy starts it from your seller data, and you complete it on Adyen's onboarding page, where Adyen verifies your organisation and its bank account.",
    aboutAgency:
      "Your organisation sells itself: buyers pay through Adyen, your share goes straight into your balance account at Adyen and the platform keeps its commission; payouts go to your bank account. Open your account at Adyen once: Academy starts it from your seller data, and you complete it on Adyen's onboarding page.",
    platformMissing: "The platform hasn't set up Adyen yet.",
    connected: "opened",
    notConnected: "not opened",
    sellerMissing: "Adyen needs your seller data first: {fields}. Enter it under Seller data.",
    start: "Open the account at Adyen",
    continue: "Continue at Adyen",
    paymentsOn: "Takes payments: yes",
    paymentsOff: "Takes payments: not yet",
    payoutsOn: "Pays out to your bank: yes",
    payoutsOff: "Pays out to your bank: not yet",
    verification: "verification: {status}",
    problems: "Adyen still asks for: {problems}",
    ready: "Ready: payments and payouts go through Adyen.",
    checked: "Checked with Adyen on {date}",
    back: "Back from Adyen. The state below is read from Adyen again.",
    disconnect: "Forget the account",
    disconnectConfirm:
      "Forget your Adyen account in Academy? Sales and payouts through Adyen stop until it is opened again. The account and its balance stay at Adyen.",
  },
  /** The organisation's own Adyen merchant account, outside the marketplace (ADR 0273). */
  own: {
    title: "Adyen (your own account)",
    about:
      "Sell with your own Adyen merchant account: buyers pay you directly on Adyen's payment page, the platform takes no fee, and Academy issues the invoices in your name. Course bundles, subscriptions and payment on invoice aren't offered with Adyen.",
    notConnected: "not connected",
    notReady: "not ready yet",
    ready: "ready",
    test: "Adyen test",
    merchant: "Merchant account: {name}",
    key: "API key ending in {hint}",
    checked: "Checked with Adyen on {date}",
    webhookTitle: "Webhook in your Customer Area",
    webhookHow:
      "In your Adyen Customer Area, under Developers → Webhooks, create a standard webhook with this address and the events {events}. Generate its HMAC key there and enter it below. Then send a test notification from the webhook's page.",
    webhookUrl: "Webhook address",
    webhookChecked: "Last signed webhook received on {date}.",
    webhookWaiting: "No signed webhook has arrived yet. Until one has, you can't sell with Adyen.",
    webhookRefresh: "Reload",
    klarna: "Klarna is on in my Adyen account",
    klarnaHint: "Turn Klarna on at Adyen first. Buyers then see it on Adyen's payment page.",
    credentialsHint:
      "You find the merchant account and the API key (of an API credential with the Checkout role) in your Customer Area under Developers → API credentials. They are stored encrypted and only ever entered here.",
    merchantAccount: "Merchant account",
    apiKey: "API key",
    hmacKey: "HMAC key of the webhook",
    useLive: "This is a live account",
    livePrefix: "Live URL prefix",
    livePrefixHint:
      "Shown in your Customer Area under Developers → API URLs, for example 1797a841fbb37ca7-YourCompany.",
    save: "Check and save",
    cancel: "Cancel",
    change: "Change credentials",
    connect: "Enter credentials",
    disconnect: "Forget the account",
    disconnectConfirm:
      "Remove your own Adyen account from Academy? This deletes its credentials in Academy, and new purchases are paid through Stripe again. The account itself stays at Adyen. Its webhooks are no longer accepted, so refunds you make there afterwards no longer reach Academy.",
  },
};
