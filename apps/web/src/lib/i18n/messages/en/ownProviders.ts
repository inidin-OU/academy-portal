/** Organisations' own payment providers (ADR 0259): the provider on the own account and the own tax rates for Academy's invoices. */
export default {
  title: "Provider for your own account",
  hint: "New purchases are paid through this provider. Course bundles and subscriptions need Stripe or Mollie, payment on invoice needs Stripe.",
  saved: "Provider saved.",
  choose: "Choose a provider",
  providers: { stripe: "Stripe", mollie: "Mollie", viva: "Viva", adyen: "Adyen" },
  tax: {
    title: "Tax rates for your invoices",
    about:
      "Academy issues the invoices for your sales in your name. These rates apply to them, per country of the buyer and kind of sale; * stands for any other. Prices are gross: the tax is the rate's share of the price. Without rates of your own, the platform's apply.",
    none: "No rates of your own: the platform's apply.",
    country: "Country",
    kind: "Kind",
    kinds: { any: "Any", course: "Courses", live: "Live sessions", mentoring: "Mentoring" },
    rate: "Rate (%)",
    note: "Note on the invoice",
    add: "Add a rate",
    remove: "Remove",
    save: "Save rates",
    saved: "Tax rates saved.",
  },
};
