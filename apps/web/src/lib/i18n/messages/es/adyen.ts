// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/adyen";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Adyen",
    about:
      "La plataforma le abona su parte del marketplace a través de Adyen en su cuenta bancaria. Abra su cuenta en Adyen una sola vez: Academy inicia el proceso a partir de sus datos de vendedor y usted lo completa en la página de alta de Adyen, donde Adyen verifica su organización y su cuenta bancaria.",
    aboutAgency:
      "Su organización se encarga de la venta: los compradores pagan a través de Adyen, su parte se ingresa directamente en su cuenta de saldo de Adyen y la plataforma se queda con su comisión; los pagos se transfieren a su cuenta bancaria. Abra su cuenta en Adyen una sola vez: Academy inicia el proceso a partir de sus datos de vendedor y usted lo completa en la página de alta de Adyen.",
    platformMissing: "La plataforma aún no ha configurado Adyen.",
    connected: "abierta",
    notConnected: "sin abrir",
    sellerMissing: "Adyen necesita primero sus datos de vendedor: {fields}. Introdúzcalos en «Datos del vendedor».",
    start: "Abrir la cuenta en Adyen",
    continue: "Continuar en Adyen",
    paymentsOn: "Acepta pagos: sí",
    paymentsOff: "Acepta pagos: aún no",
    payoutsOn: "Paga a su banco: sí",
    payoutsOff: "Paga a su banco: aún no",
    verification: "Verificación: {status}",
    problems: "Adyen sigue solicitando: {problems}",
    ready: "Listo: los pagos y transferencias se gestionan a través de Adyen.",
    checked: "Comprobado con Adyen el {date}",
    back: "De vuelta de Adyen. El estado que se muestra a continuación se lee de nuevo desde Adyen.",
    disconnect: "Olvidar la cuenta",
    disconnectConfirm:
      "¿Olvidar su cuenta de Adyen en Academy? Las ventas y los pagos a través de Adyen se detienen hasta que se vuelva a abrir. La cuenta y su saldo se quedan en Adyen.",
  },
  own: {
    title: "Adyen (su propia cuenta)",
    about:
      "Venda con su propia cuenta de comerciante de Adyen: los compradores le pagan directamente en la página de pago de Adyen, la plataforma no cobra comisión alguna y Academy emite las facturas a su nombre. Los paquetes de cursos, las suscripciones y el pago contra factura no están disponibles con Adyen.",
    notConnected: "No conectado",
    notReady: "Aún no está listo",
    ready: "Listo",
    test: "Prueba de Adyen",
    merchant: "Cuenta de comerciante: {name}",
    key: "Clave de API que termina en {hint}",
    checked: "Verificado con Adyen el {date}",
    webhookTitle: "Webhook en su Área de clientes",
    webhookHow:
      "En su Área de Clientes de Adyen, en Desarrolladores → Webhooks, cree un webhook estándar con esta dirección y los eventos {events}. Genere allí su clave HMAC e introdúzcala a continuación. A continuación, envíe una notificación de prueba desde la página del webhook.",
    webhookUrl: "Dirección del webhook",
    webhookChecked: "Último webhook firmado recibido el {date}.",
    webhookWaiting:
      "Aún no se ha recibido ningún webhook firmado. Hasta que se reciba uno, no podrá realizar ventas con Adyen.",
    webhookRefresh: "Actualizar",
    klarna: "Klarna está activado en mi cuenta de Adyen",
    klarnaHint: "Active primero Klarna en Adyen. Después, los compradores lo verán en la página de pago de Adyen.",
    credentialsHint:
      "Puede encontrar la cuenta de comerciante y la clave API (de una credencial API con el rol «Checkout») en su Área de cliente, en Desarrolladores → Credenciales API. Se almacenan cifradas y solo se introducen aquí.",
    merchantAccount: "Cuenta de comerciante",
    apiKey: "Clave de API",
    hmacKey: "Clave HMAC del webhook",
    useLive: "Es una cuenta de producción (live)",
    livePrefix: "Prefijo de URL de producción",
    livePrefixHint:
      "La encontrará en su Área de cliente, en Desarrolladores → URL de API, por ejemplo, 1797a841fbb37ca7-SuEmpresa.",
    save: "Compruebe y guarde",
    cancel: "Cancelar",
    change: "Cambiar credenciales",
    connect: "Introduzca las credenciales",
    disconnect: "Olvidar la cuenta",
    disconnectConfirm:
      "¿Desea eliminar su cuenta de Adyen en Academy? Esto eliminará sus credenciales en Academy y las nuevas compras se pagarán de nuevo a través de Stripe. La cuenta en sí permanecerá en Adyen. Sus webhooks ya no se aceptarán, por lo que los reembolsos que realice allí posteriormente ya no llegarán a Academy.",
  },
} satisfies Widen<typeof en>;
