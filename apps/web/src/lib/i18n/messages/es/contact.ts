// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/contact";
import type { Widen } from "../../types";

export default {
  links: {
    contact: "Contacto",
    dataRequest: "Sus datos",
  },
  form: {
    name: "Su nombre",
    email: "Correo electrónico",
    optional: "opcional",
    website: "Sitio web",
    sending: "Enviando…",
    rateLimit: "Demasiados intentos. Vuelva a intentarlo dentro de una hora.",
    invalid: "Revise sus datos.",
    error: "No ha funcionado. Vuelva a intentarlo en un momento.",
    privacyNotice: "Solo usamos sus datos para responderle. Más información en nuestra {privacyLink}.",
    privacyLink: "política de privacidad",
  },
  contact: {
    badge: "Contacto",
    title: "Escríbanos.",
    intro:
      "¿Tiene alguna pregunta sobre {product}, una demostración para su organización o cualquier otro asunto? Leemos todos los mensajes y respondemos por correo electrónico.",
    topics: {
      general: "Pregunta general",
      organisations: "{product} para mi organización",
      press: "Prensa",
      other: "Otra cosa",
    },
    message: "Su mensaje",
    supportHint: "¿Ha iniciado sesión? En Ayuda puede abrir un ticket de soporte y seguir allí las respuestas.",
    privacyHint: "¿Se trata de los datos que tenemos sobre usted? Use la {dataRequestLink}.",
    dataRequestLink: "solicitud de datos",
    response: "Solemos responder en un plazo de dos días laborables.",
    successTitle: "Gracias, hemos recibido su mensaje.",
    success: "Le responderemos por correo electrónico. En breve recibirá una confirmación.",
    direct: "También puede escribirnos directamente a {email}.",
  },
  dataRequest: {
    badge: "Sus datos",
    title: "Pregunte qué datos tenemos sobre usted.",
    intro:
      "Puede saber qué datos personales tenemos sobre usted, obtener una copia, pedir que se rectifiquen o supriman, limitar su uso u oponerse a él. Respondemos en el plazo de un mes.",
    kind: "¿Qué desea?",
    kinds: {
      access: "Saber qué datos tienen sobre mí",
      portability: "Una copia de mis datos en un formato legible por máquina",
      correction: "Rectificar datos incorrectos o incompletos",
      deletion: "Suprimir mis datos",
      restriction: "Limitar el uso de mis datos",
      objection: "Oponerme al uso de mis datos",
      optOut: "No vender ni compartir mis datos",
      other: "Otra pregunta sobre mis datos",
    },
    details: "Detalles {optional}",
    detailsHint: "Por ejemplo, el periodo, la organización o lo que deba rectificarse.",
    emailHint:
      "Use la dirección de su cuenta o de nuestra correspondencia. Le enviaremos allí un enlace de confirmación.",
    submit: "Enviar solicitud",
    successTitle: "Confirme su solicitud.",
    success:
      "Hemos enviado un enlace a {email}. Su solicitud cuenta en cuanto lo abra. El enlace es válido durante siete días.",
    successHint: "¿No le ha llegado? Revise la carpeta de spam. Si la dirección tiene un error, no llegará nada.",
    confirming: "Confirmando su solicitud…",
    confirmedTitle: "Gracias, su solicitud está confirmada.",
    confirmed: "Respondemos en el plazo de un mes y ahora le enviamos una confirmación por correo electrónico.",
    invalidLink: "Este enlace no es válido o ha caducado. Envíe de nuevo la solicitud.",
    newRequest: "Nueva solicitud",
    accountHint:
      "¿Tiene una cuenta? Inicie sesión y haga la solicitud en {accountLink}: sin correo de confirmación, y allí puede descargar sus datos al instante.",
    accountLink: "Mi cuenta → Mis datos",
  },
  account: {
    title: "Solicitud sobre sus datos",
    hint: "Pregunte qué datos tenemos sobre usted o pida una copia, una rectificación o la supresión. Respondemos en el plazo de un mes por correo electrónico a {email}.",
    requestFor: "Solicitud para {name} ({email})",
    sent: "Hemos recibido su solicitud (número {id}). Respondemos en el plazo de un mes y le hemos enviado una confirmación por correo electrónico.",
    another: "Otra solicitud",
  },
  gpc: {
    detected:
      "Su navegador envía Global Privacy Control. Lo respetamos: lo consideramos su oposición a cualquier venta o cesión de sus datos personales.",
    always:
      "No vendemos datos personales, no los compartimos con fines publicitarios y no utilizamos ningún sistema de seguimiento. El «Global Privacy Control» se respeta en todas las páginas de {product}.",
  },
} satisfies Widen<typeof en>;
