// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/viva";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Viva",
    about:
      "La plataforma le abona su parte del marketplace a través de Viva: una ejecución de pago la transfiere a su cuenta en Viva, que a su vez la abona en su cuenta bancaria. Abra su cuenta en Viva una sola vez: Academy inicia el proceso a partir de sus datos de vendedor y usted lo completa en la página de Viva, donde Viva verifica su organización.",
    aboutAgency:
      "Su organización vende por sí misma: los compradores le pagan a través de Viva, y Viva retiene de cada pago la comisión de la plataforma y se la entrega a la plataforma. Abra su cuenta de comerciante en Viva una sola vez, mediante la invitación de la plataforma; Viva verifica allí su organización.",
    platformMissing: "La plataforma aún no ha configurado Viva para esto.",
    connected: "abierta",
    notConnected: "sin abrir",
    kindMismatch:
      "Esta cuenta de Viva se abrió para el otro modelo de venta. Elimínela de Academy con la opción «Olvidar la cuenta» y, a continuación, vuelva a abrirla.",
    sellerMissing: "Viva necesita primero sus datos de vendedor: {fields}. Introdúzcalos en «Datos del vendedor».",
    start: "Abrir la cuenta en Viva",
    continue: "Continuar en Viva",
    verifiedOn: "Verificada por Viva: sí",
    verifiedOff: "Verificada por Viva: aún no",
    paymentsOn: "Acepta pagos: sí",
    paymentsOff: "Acepta pagos: aún no",
    demo: "En la demo de Viva la página de invitación no funciona; regístrese en la demo e introduzca el ID de cuenta conectada {id}.",
    checked: "Comprobado con Viva el {date}",
    ready: "Listo: su parte se abona a través de Viva.",
    readyAgency: "Listo: los compradores le pagan a través de Viva.",
    back: "De vuelta de Viva. El estado que se muestra a continuación se ha vuelto a leer de Viva.",
    disconnect: "Olvidar la cuenta",
    disconnectConfirm:
      "¿Olvidar su cuenta de Viva en Academy? Las ventas y los pagos a través de Viva se detienen hasta que se vuelva a abrir. La cuenta y su saldo se quedan en Viva.",
  },
  own: {
    title: "Viva (su propia cuenta)",
    about:
      "Venda con su propia cuenta de comerciante de Viva: los compradores le pagan directamente a usted, la plataforma no cobra ninguna comisión y Academy emite las facturas a su nombre. Introduzca las credenciales de su cuenta una sola vez; Academy las verifica con Viva y configura su fuente de pago en su cuenta. Los paquetes de cursos, las suscripciones y el pago contra factura no están disponibles con Viva.",
    notConnected: "No conectado",
    notReady: "aún no está disponible",
    ready: "listo",
    demo: "Demostración de Viva",
    merchant: "ID de comerciante: {id}",
    client: "Cliente de Smart Checkout: {id} (secreto {hint})",
    sourceOn: "Fuente de pago en su cuenta de Viva: configurada",
    sourceOff: "Fuente de pago en su cuenta de Viva: aún no configurada",
    checked: "Comprobado con Viva el {date}",
    webhookTitle: "Webhook en su panel de control de Viva",
    webhookHow:
      "En su panel de control de Viva, en Configuración → Acceso a la API → Webhooks, cree un webhook con esta dirección para cada uno de estos eventos: {events}. Viva comprueba la dirección cuando usted la guarda.",
    webhookUrl: "Dirección del webhook",
    webhookChecked: "Viva comprobó la dirección el {date}.",
    webhookWaiting: "Viva aún no ha verificado la dirección. Hasta que lo haga, no podrá vender con Viva.",
    webhookRefresh: "Actualizar",
    klarna: "Klarna está activado en mi cuenta de Viva",
    klarnaHint: "Active primero Klarna en Viva. Después, los compradores lo verán en la página de pago de Viva.",
    credentialsHint:
      "Puede consultarlos en su panel de control de Viva, en Configuración → Acceso a la API. Se almacenan cifrados y solo deben introducirse aquí.",
    merchantId: "ID de comerciante",
    apiKey: "Clave de API",
    clientId: "ID de cliente de Smart Checkout",
    clientSecret: "Clave del cliente de Smart Checkout",
    useDemo: "Se trata de una cuenta de la versión de demostración de Viva (para probarla)",
    save: "Revisar y guardar",
    cancel: "Cancelar",
    change: "Modificar credenciales",
    connect: "Introduzca sus credenciales",
    disconnect: "Olvidar cuenta",
    disconnectConfirm:
      "¿Desea eliminar su cuenta de Viva en Academy? Esto borrará sus credenciales en Academy y las nuevas compras se pagarán de nuevo a través de Stripe. La cuenta en sí permanecerá en Viva. Los reembolsos que realice allí posteriormente ya no llegarán a Academy.",
  },
} satisfies Widen<typeof en>;
