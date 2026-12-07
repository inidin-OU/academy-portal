// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/marketplace-stripe";
import type { Widen } from "../../types";

export default {
  title: "Pagos a través de Stripe",
  about:
    "La plataforma paga la parte del marketplace de su organización en su propia cuenta de Stripe. Conéctela una vez a través de Stripe: Stripe comprueba quién es usted y registra su cuenta bancaria; después paga a su banco según su calendario.",
  aboutAgency:
    "Su organización vende por sí misma: los compradores pagan en su propia cuenta de Stripe y la plataforma retiene su comisión por el camino. Conéctela una vez a través de Stripe: Stripe comprueba quién es usted y registra su cuenta bancaria; después paga a su banco según su calendario.",
  ready: "lista",
  notReady: "aún no lista",
  platformMissing: "La plataforma aún no ha conectado su cuenta de Stripe.",
  chargesOn: "Acepta pagos: sí",
  chargesOff: "Acepta pagos: todavía no",
  transfersOn: "Recibe pagos de la plataforma: sí",
  transfersOff: "Recibe pagos de la plataforma: todavía no",
  payoutsOn: "Paga a su banco: sí",
  payoutsOff: "Paga a su banco: todavía no",
  due: "Stripe aún necesita {count} datos suyos.",
  checked: "Comprobado con Stripe el {date}",
  connect: "Conectar con Stripe",
  continue: "Continuar en Stripe",
  update: "Cambiar datos en Stripe",
  dashboard: "Abrir su panel de Stripe",
  provider: "Pagado a través de",
  providerHint: "Si la plataforma ofrece varias vías, elija cómo se paga a su organización.",
  providerAuto: "Automáticamente (Stripe cuando esté lista, si no la siguiente vía)",
  providerNames: {
    stripe: "Stripe Connect",
    mollie: "Mollie Connect",
    mangopay: "Mangopay",
    adyen: "Adyen for Platforms",
    viva: "Viva.com",
    manual: "Manual: liquidaciones y un archivo de pagos",
  },
} satisfies Widen<typeof en>;
