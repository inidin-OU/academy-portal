// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/mollie";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mollie",
    about:
      "La plataforma paga la parte del marketplace de su organización en su propia cuenta de Mollie. Conéctela una vez: inicia sesión en Mollie (o se registra allí) y permite a la plataforma enrutar pagos hacia ella; Mollie paga a su banco.",
    aboutAgency:
      "Su organización vende ella misma: los compradores pagan en su propia cuenta de Mollie y la plataforma retiene su comisión por el camino. Conéctela una vez: inicia sesión en Mollie (o se registra allí) y permite a la plataforma cobrar en su nombre.",
    aboutOwn:
      "Venda con su propia cuenta de Mollie: los compradores pagan en ella, Mollie transfiere el importe a su banco y la plataforma no cobra comisión. Academy emite las facturas en su nombre. Conéctela una sola vez: inicie sesión en Mollie (o regístrese allí) y autorice a la plataforma a aceptar pagos por usted.",
    klarna: "Klarna está activado en mi cuenta de Mollie",
    klarnaHint:
      "Active primero Klarna en su panel de Mollie. Los compradores indican entonces su nombre y su dirección de facturación, que Academy transmite a Mollie y no conserva.",
    klarnaSaved: "Guardado.",
    subscriptionsHint:
      "Para vender suscripciones a cursos con Mollie, vuelva a conectar su cuenta: Mollie le pedirá entonces que autorice también los clientes, los mandatos y las suscripciones.",
    platformMissing: "La plataforma aún no ha configurado Mollie.",
    connected: "conectada",
    notConnected: "no conectada",
    connect: "Conectar con Mollie",
    reconnect: "Conectar de nuevo",
    disconnect: "Desconectar",
    disconnectConfirm:
      "¿Desconectar su cuenta de Mollie? Las ventas y los pagos a través de Mollie se detienen hasta que la vuelva a conectar.",
    onboarding: {
      "needs-data": "Mollie aún necesita datos suyos.",
      "in-review": "Mollie está revisando sus datos.",
      completed: "Mollie ha revisado sus datos.",
    },
    paymentsOn: "Acepta pagos: sí",
    paymentsOff: "Acepta pagos: todavía no",
    settlementsOn: "Paga a su banco: sí",
    settlementsOff: "Paga a su banco: todavía no",
    checked: "Comprobado con Mollie el {date}",
    back: {
      done: "Su cuenta de Mollie está conectada.",
      cancelled: "La conexión se canceló en Mollie.",
      error: "La conexión no ha funcionado. Inténtelo de nuevo.",
      taken: "Esta cuenta de Mollie ya está conectada a otra organización.",
      inUse:
        "Su cuenta de Mollie conectada sigue gestionando las compras de cursos, por lo que otra cuenta aún no puede sustituirla.",
    },
  },
} satisfies Widen<typeof en>;
