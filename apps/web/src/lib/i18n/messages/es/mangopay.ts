// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/mangopay";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mangopay",
    about:
      "La plataforma le paga la parte del marketplace que le corresponde a través de Mangopay en su cuenta bancaria. Abra su cuenta en Mangopay una vez: se autentica allí, Mangopay verifica su organización y usted confirma su cuenta bancaria.",
    aboutAgency:
      "Su organización vende por sí misma: los compradores pagan a través de Mangopay, la plataforma se queda con su comisión y la parte de su organización va a su cuenta bancaria. Abra su cuenta en Mangopay una vez: se autentica allí, Mangopay verifica su organización y usted confirma su cuenta bancaria.",
    platformMissing: "La plataforma todavía no ha configurado Mangopay.",
    connected: "abierta",
    notConnected: "sin abrir",
    sellerMissing: "Mangopay necesita primero sus datos de vendedor: {fields}. Introdúzcalos en Datos del vendedor.",
    form: {
      title: "Abrir la cuenta en Mangopay",
      intro:
        "Mangopay abre la cuenta de su organización con sus datos de vendedor y su representante legal. Los datos del representante solo van a Mangopay; Academy no los guarda. Al abrirla, acepta las condiciones de Mangopay.",
      type: "Tipo de organización",
      types: {
        BUSINESS: "Empresa",
        ORGANIZATION: "Asociación o fundación",
        SOLETRADER: "Autónomo",
        PARTNERSHIP: "Sociedad de personas",
      },
      firstName: "Nombre del representante",
      lastName: "Apellidos del representante",
      email: "Correo del representante",
      birthday: "Fecha de nacimiento",
      nationality: "Nacionalidad (dos letras, p. ej. ES)",
      residence: "País de residencia (dos letras)",
      submit: "Abrir la cuenta y autenticarse",
    },
    steps: {
      authenticate: "Autenticarse en Mangopay",
      verify: "Solicitar la verificación de la organización",
      recipient: "Confirmar la cuenta bancaria",
    },
    stepsAbout: {
      authenticate: "El representante confirma su identidad en Mangopay (el enlace dura diez minutos).",
      verify: "Mangopay comprueba la organización y sus documentos en sus propias páginas; puede tardar unos días.",
      recipient:
        "El IBAN de sus datos de vendedor pasa a ser la cuenta a la que paga Mangopay; usted lo confirma en Mangopay.",
    },
    user: {
      ACTIVE: "Autenticada: sí",
      PENDING_USER_ACTION: "Autenticada: todavía no",
    },
    verifiedOn: "Verificada: sí",
    verifiedOff: "Verificada: todavía no",
    verification: "Verificación: {status}",
    recipientOn: "Cuenta bancaria confirmada: sí",
    recipientOff: "Cuenta bancaria confirmada: todavía no",
    ready: "Lista: los pagos y los cobros pasan por Mangopay.",
    checked: "Comprobado con Mangopay el {date}",
    back: "De vuelta de Mangopay. El estado de abajo se vuelve a leer en Mangopay.",
    disconnect: "Olvidar la cuenta",
    disconnectConfirm:
      "¿Olvidar su cuenta de Mangopay en Academy? Las ventas y los pagos a través de Mangopay se detienen hasta que se vuelva a abrir. La cuenta y lo que hay en su monedero se quedan en Mangopay.",
  },
} satisfies Widen<typeof en>;
