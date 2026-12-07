// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/premium";
import type { Widen } from "../../types";

export default {
  title: "Pro",
  subtitle:
    "Academy es gratuita, con su IA incluida. Pro añade funciones para aprender de forma más organizada y personal, por una cuota mensual o anual.",
  what: "Pro para estudiantes",
  activeBadge: "Pro activo",
  freeBadge: "Free",
  features: {
    planner: "Planificador personal con objetivos, plan semanal y recordatorios",
    ownDocuments: "Sus propios documentos en el compañero de aprendizaje con IA",
    flashcards: "Tarjetas con repetición espaciada",
    insights: "Estadísticas personales de aprendizaje en todas sus organizaciones",
    lab: "Laboratorio: páginas web con vista previa en directo y sus propios programas, guardados con versiones",
  },
  notEligible: "Usted aprende con una organización, que decide cuáles de estas funciones recibe.",
  manual: "El equipo de la plataforma le ha dado Pro.",
  manualUntil: "El equipo de la plataforma le ha dado Pro hasta el {date}.",
  yourPlan: "Su Pro: {price} {interval}",
  per: {
    month: "al mes",
    year: "al año",
  },
  plans: {
    month: "Mensual",
    year: "Anual",
  },
  trialUntil: "Prueba gratuita hasta el {date}. Si no cancela antes, la suscripción empieza y se cobra.",
  renews: "Se renueva el {date}.",
  pastDue:
    "El último pago falló. Stripe lo vuelve a intentar; actualice su método de pago en el portal para que Pro continúe.",
  endsOn: "Suscripción cancelada: Pro finaliza el {date}. No se te cobrará nada más.",
  ended: "Su suscripción ha terminado.",
  resume: "Mantener la versión Pro",
  cancel: "Cancelar",
  cancelConfirm: "¿Cancelar Pro? Seguirá activa hasta {date} y luego se cancelará; no se te cobrará nada más.",
  portal: "Facturas y método de pago",
  cancelRule:
    "Mensual: cancelable en cualquier momento hasta el último día antes de la renovación, con efecto al final del mes pagado. Anual: dura un año, después continúa mensualmente y puede cancelarse cada mes. Tras una renovación, se adeuda el nuevo mes.",
  unavailable: "Pro aún no se puede contratar. Inténtelo de nuevo más tarde.",
  choose: "Elija su plan",
  trial: "Pruébelo gratis {days} días. Después, {price} {interval}, salvo que cancele durante la prueba.",
  noTrial: "Ya disfrutó de su prueba gratuita: la suscripción empieza de inmediato.",
  accept:
    "Acepto las <terms>condiciones de la versión Pro</terms> y soy consciente de que la suscripción se renueva automáticamente hasta que la cancele.",
  startTrial: "Empezar prueba gratuita",
  buy: "Contratar la versión Pro",
  stripe: "Usted paga en la página segura de Stripe; Academy nunca ve su tarjeta.",
  yearThen:
    "Dura hasta el {date}, después continúa mensualmente por {price}, cancelable cada mes. Puede cancelar hasta el {date}.",
  yearNote: "Primer año fijo, después mensual por {price}, cancelable cada mes.",
  terminate: {
    cancelTitle: "Cancelar contratos aquí",
    withdrawTitle: "Desistir del contrato aquí",
    kinds: {
      cancel: "Cancelación",
      withdraw: "Desistimiento",
    },
    cancelIntro:
      "Cancele su suscripción Pro. A continuación verá una página de confirmación, y le confirmaremos la recepción por correo.",
    withdrawIntro:
      "En los 14 días siguientes a la contratación puede desistir del contrato Pro sin indicar motivos. Pro termina de inmediato y le devolvemos lo que pagó.",
    contract: "Contrato",
    account: "Su cuenta",
    ticket: "¿Tienes alguna otra duda o no estás seguro de qué contrato es?",
    openTicket: "Abrir un ticket",
    contractLabel: "¿De qué contrato se trata?",
    contracts: {
      premium: "Academy Pro",
      organisation:
        "Una compra a una organización: un curso, una suscripción a un curso, una sesión en directo o mentoría",
      academy: "Un curso a petición o un paquete de puntos de Academy",
    },
    reference: "¿De qué contrato se trata exactamente? (opcional)",
    referenceHint:
      "La organización, el curso o el número de pedido. Remitimos su declaración al vendedor del contrato.",
    cancelIntroOther:
      "Cancele un contrato. A continuación verá una página de confirmación, y le confirmaremos la recepción por correo.",
    withdrawIntroOther:
      "En los 14 días siguientes a la celebración del contrato, por lo general puede desistir sin indicar motivos. En el caso de contenidos digitales que aceptó recibir de inmediato, el derecho de desistimiento puede haberse extinguido. Remitimos su declaración al vendedor del contrato.",
    type: "Tipo de cancelación",
    ordinary: "Cancelación ordinaria",
    extraordinary: "Cancelación por causa justificada (extraordinaria)",
    when: "La cancelación ordinaria surte efecto en la siguiente fecha posible: el final del periodo pagado.",
    reasonRequired: "Motivo de la cancelación extraordinaria",
    reasonOptional: "Motivo (opcional)",
    next: "Continuar",
    check: "Revise su declaración",
    what: "Declaración",
    who: "Nombre y correo",
    whenLabel: "Fecha de efecto",
    next_possible: "en la siguiente fecha posible",
    confirmCancel: "Cancelar ahora",
    confirmWithdraw: "Confirmar desistimiento",
    back: "Atrás",
    other: "También puede cancelar o desistir por correo electrónico a {email}.",
    withdrawalInfo: "Derecho de desistimiento y formulario modelo",
    received: "Recibida el",
    endsOn: "La versión Pro termina el",
    endedOn: "La suscripción Pro finalizó el",
    refund: "Reembolso",
    done: {
      cancelled: "Hemos recibido su cancelación",
      withdrawn: "Hemos recibido su desistimiento",
      already_ended: "Hemos recibido su declaración: su suscripción ya ha terminado",
      not_found: "Hemos recibido su declaración",
      late_withdrawal: "Hemos recibido su desistimiento",
      received: "Se ha recibido su declaración",
    },
    review: "Nuestro equipo lo revisará y le responderá por correo electrónico.",
    mailed:
      "Hemos enviado esta confirmación al correo electrónico de su cuenta. También puede guardar o imprimir esta página.",
    receivedHint:
      "Si la dirección pertenece a una cuenta con nosotros, le hemos enviado allí la confirmación; en ella se indica quién tramita su declaración. También puede guardar o imprimir esta página como justificante.",
    notFoundHint:
      "No encontramos ningún contrato Pro activo para esta dirección. Si tiene uno, escriba a {email}. Puede guardar o imprimir esta página como prueba.",
    print: "Guardar o imprimir",
  },
  aiFree:
    "El compañero de aprendizaje con IA, las preguntas de práctica y la traducción de mensajes de la comunidad son gratuitos para todos, hasta {count} solicitudes de IA al día.",
  reworking:
    "Pro se está rediseñando: funciones para aprender de forma más organizada y personal, como un planificador de aprendizaje, sus propios documentos en el compañero de aprendizaje, tarjetas y estadísticas personales. Le avisaremos cuando empiece.",
} satisfies Widen<typeof en>;
