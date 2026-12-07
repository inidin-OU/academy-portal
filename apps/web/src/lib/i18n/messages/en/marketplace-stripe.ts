/** Finances → Sales & payments → Auszahlungen über Stripe (ADR 0205). */
export default {
  title: "Payouts through Stripe",
  about:
    "The platform pays your marketplace share into your own Stripe account. Connect it once through Stripe: Stripe checks who you are and takes your bank account; it then pays out to your bank on its schedule.",
  aboutAgency:
    "Your organisation sells itself: buyers pay into your own Stripe account, and the platform keeps its commission on the way. Connect it once through Stripe: Stripe checks who you are and takes your bank account; it then pays out to your bank on its schedule.",
  ready: "ready",
  notReady: "not ready yet",
  platformMissing: "The platform hasn't connected its Stripe account yet.",
  chargesOn: "Takes payments: yes",
  chargesOff: "Takes payments: not yet",
  transfersOn: "Receives payouts from the platform: yes",
  transfersOff: "Receives payouts from the platform: not yet",
  payoutsOn: "Pays out to your bank: yes",
  payoutsOff: "Pays out to your bank: not yet",
  due: "Stripe still needs {count} details from you.",
  checked: "Checked with Stripe on {date}",
  connect: "Connect with Stripe",
  continue: "Continue at Stripe",
  update: "Update details at Stripe",
  dashboard: "Open your Stripe dashboard",
  provider: "Paid through",
  providerHint: "Where the platform offers several ways, choose how your organisation is paid.",
  providerAuto: "Automatically (Stripe once ready, otherwise the next one)",
  providerNames: {
    stripe: "Stripe Connect",
    mollie: "Mollie Connect",
    mangopay: "Mangopay",
    adyen: "Adyen for Platforms",
    viva: "Viva.com",
    manual: "Manual: statements and a payout file",
  },
};
