// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/consents";
import type { Widen } from "../../types";

export default {
  texts: {
    keep_recordings:
      "Conservar mis grabaciones de las tareas orales de los cursos de idiomas durante 30 días, para poder volver a escucharlas. Están cifradas con mi propia clave: solo yo puedo reproducirlas; ni mis profesores ni mi organización las escuchan jamás. Puedo revocar este consentimiento en cualquier momento; en ese caso, se eliminarán las grabaciones conservadas.",
    photo_public:
      "Mostrar mi foto de perfil en las páginas públicas de {organisation}, como mi perfil de formador y la página del curso, donde también la ven las personas que no han iniciado sesión. Puedo revocar este consentimiento en cualquier momento; en ese caso, la foto se trasladará a una nueva dirección privada y las páginas públicas dejarán de mostrarla.",
    trainer_listing:
      "{organisation} puede mostrar mi perfil en su página pública de cursos, junto con mi nombre, cargo, biografía y cursos públicos, así como mi foto si la he hecho pública. Cualquier persona en Internet puede verla. Puedo revocar este consentimiento en cualquier momento; en ese caso, se eliminarán la entrada y la página.",
    organisation_offers:
      "{organisation} puede enviarme por correo electrónico sus ofertas, como vales y nuevos cursos. Los correos sobre mis reservas, pagos y sesiones se envían igualmente. Puedo revocar este consentimiento en cualquier momento en «Mi cuenta» → «Mis datos», o mediante el enlace de baja que aparece en cada correo, sin necesidad de iniciar sesión.",
    course_recommendations:
      "Recibir un correo electrónico cuando mi asistente de aprendizaje tenga novedades: nuevos cursos que se ajusten a mis intereses, cursos de otras organizaciones del catálogo público y recordatorios de mi itinerario de aprendizaje. Como máximo, un correo al día; solo indica que hay novedades, sin detallarlas. Puedo revocar este consentimiento en cualquier momento en «Mi cuenta» → «Mis datos», o mediante el enlace de baja que aparece en cada correo, sin necesidad de iniciar sesión.",
  },
  kinds: {
    keep_recordings: "Conservación de mis grabaciones de voz",
    photo_public: "Mi foto en páginas públicas",
    trainer_listing: "Mi presencia en la página pública del curso",
    organisation_offers: "Ofertas por correo electrónico",
    course_recommendations: "Noticias de mi compañero de aprendizaje por correo electrónico",
  },
  title: "Sus consentimientos",
  hint: "Lo que aceptó, con las palabras con las que lo aceptó. Puede retirar cada consentimiento aquí en cualquier momento, con la misma facilidad con la que lo otorgó.",
  given: "Otorgado el {date}",
  notGiven: "No otorgado",
  give: "Aceptar",
  withdraw: "Retirar",
  withdrawConfirm: "¿Desea retirar este consentimiento? Todo lo que permitía dejará de tener vigencia de inmediato.",
  suspended:
    "Desactivado en {date}: usted eligió esta opción antes de que se registraran los consentimientos con su texto, y el texto que aceptó no figura en el registro. Si lo desea, acepte el texto anterior.",
  confirmCurrent: "Confirme con este texto",
  newVersion:
    "El texto ha cambiado desde que dio su consentimiento. Léalo y vuelva a dar su consentimiento, o retírelo.",
  none: "Aún no hay nada que aceptar aquí.",
  foldMeta: "{given} concedido · {open} no concedido",
  history: "Historial de tus consentimientos",
  historyLine: "{kind}, {organisation}: otorgado el {given} ({via}), versión de texto {version}",
  historyWithdrawn: "Retirado el {date}",
  historyUnproven: "Desactivado en {date}, ya que su texto no constaba en el registro",
  historyUnsubscribed: "se ha dado de baja mediante el enlace de un correo electrónico el {date}",
  via: {
    account: "en su cuenta",
    booking: "Al realizar una reserva",
    learning: "en «Mi aprendizaje»",
    migration: "transferidos",
  },
  restriction: {
    title: "Restringir el tratamiento de sus datos",
    hint: "En virtud del art. 18 del RGPD, puede solicitar que se restrinja el tratamiento de sus datos, por ejemplo, mientras se comprueba su exactitud. Seleccione el alcance de dicha restricción. A estos efectos, sus datos se conservarán, pero no se utilizarán más allá de ello, sin excepción alguna, salvo que su organización (o, en el caso de una cuenta de plataforma, nosotros) registre una excepción por un motivo permitido por la ley.",
    change: "Modificar el ámbito de aplicación",
    notCovered:
      "Su inicio de sesión, su acceso a los datos y su descarga, la eliminación de su cuenta, así como sus contratos, pagos y facturas, no se incluyen en este ámbito. Para restringir dichos aspectos, envíe una solicitud de datos a continuación.",
    purposesLabel: "Qué abarca la restricción",
    purposes: {
      ai: {
        title: "Tratamiento mediante IA",
        hint: "Ninguna IA procesa lo que escribe, dice o entrega, ni los datos que ya tenemos sobre usted: el compañero de aprendizaje, los ejercicios de práctica, las pruebas de nivel, los comentarios sobre su lenguaje, los dictados y la lectura en voz alta.",
      },
      evaluation: {
        title: "Evaluación y elaboración de perfiles de su aprendizaje",
        hint: "No se realiza ninguna estimación de su dominio de las habilidades, no hay itinerario adaptativo, no hay análisis del curso, estimaciones ni previsiones sobre usted para los profesores, no hay recomendaciones, no se registra qué vídeos ve, no hay informe Pro.",
      },
      reminders: {
        title: "Recordatorios y notificaciones sobre sus datos de formación",
        hint: "No se enviarán recordatorios sobre formaciones obligatorias (ni a sus superiores), ni recordatorios o noticias de la aplicación complementaria, ni correos electrónicos de reglas de automatización que le conciernan.",
      },
      coursework: {
        title: "Sus trabajos del curso",
        hint: "Su progreso, las respuestas a los cuestionarios, los trabajos entregados y su calificación, así como los envíos de los trabajos de laboratorio y del Creative Space, no se procesan, y no se conservan grabaciones de voz. No podrá entregar trabajos mientras esta restricción esté vigente.",
      },
      communications: {
        title: "Sus mensajes",
        hint: "No envíe mensajes ni preguntas a los profesores, y no recibirá correos electrónicos que le avisen de nuevos mensajes. Los mensajes que le envíen otras personas se conservan.",
      },
    },
    ground: "¿Por qué restringe el tratamiento?",
    grounds: {
      accuracy: "Mis datos son incorrectos y quiero que se restrinja su tratamiento hasta que se verifiquen",
      unlawful: "El tratamiento es ilícito y prefiero que se restrinja en lugar de que se eliminen mis datos",
      legal_claims: "Necesito que se conserven los datos para una reclamación legal",
      objection: "Me he opuesto al tratamiento y la decisión aún está pendiente",
    },
    bases: {
      consent: "Con su consentimiento",
      legal_claims: "para reclamaciones legales",
      protection_of_others: "para proteger los derechos de otra persona",
      public_interest: "por un interés público importante",
    },
    restrict: "Restringir el tratamiento",
    confirm:
      "¿Desea restringir el tratamiento de sus datos en relación con lo que haya seleccionado? Se detendrá de inmediato, con carácter provisional, y se indicará a sus organizaciones que lo revisen.",
    since: "Restringido de forma provisional desde {date}. Motivo: {ground}",
    reviewOrganisation: "Su organización revisará la solicitud: {organisations}.",
    reviewPlatform: "Revisaremos tu solicitud.",
    exceptions: "Excepciones",
    exceptionLine: "{who} ha hecho una excepción para {purpose} ({basis}) en {date}. Motivo:",
    liftAnnounced:
      "{who} levantará la restricción sobre {date}, donde se tratan sus datos. Si no está de acuerdo, comuníqueselo antes de esa fecha. Su motivo:",
    liftedBy:
      "{who} ha levantado la restricción sobre {date}, donde se tratan sus datos. Puede volver a solicitarlo aquí. Su motivo:",
    save: "Guardar",
    lift: "Levantar la restricción",
    liftConfirm: "¿Levantar la restricción? Sus datos se tratarán como antes, y se informará a sus organizaciones.",
    told: "Cualquier cambio o levantamiento de la restricción se comunicará a las organizaciones. La restricción no caduca por sí sola: solo usted puede levantarla, o el revisor tras informarle.",
  },
  profiling: {
    title: "Oponerse a la elaboración de perfiles",
    hint: "Puede oponerse a que se le elabore un perfil. Para su propio aprendizaje en la plataforma, la Academy le ofrece esta opción de forma voluntaria; cuando su organización evalúe su aprendizaje en base a sus intereses legítimos, se trata de un derecho que le asiste en virtud del artículo 21 del RGPD. En ese caso, la Academy no mantendrá ninguna valoración sobre su dominio de las competencias, le mostrará cada curso en su orden original en lugar de seguir una ruta adaptativa, le excluirá de los análisis del curso a los que tienen acceso sus profesores y no le ofrecerá recomendaciones ni recordatorios basados en su actividad. Por lo demás, nada cambia para usted.",
    object: "Oponerse a la elaboración de perfiles",
    since: "Presentó su oposición el {date}.",
    resume: "Retirar mi objeción",
  },
  recipients: {
    title: "¿Quién ha recibido tus datos?",
    hint: "Cuando se corrijan, supriman o restrinjan sus datos, se informará a estos destinatarios (art. 19 del RGPD), en la medida en que la Academy pueda hacerlo.",
    foldCount: "{count, plural, =0 {Sin destinatarios} other {# destinatarios} one {# destinatario}}",
    foldNotices:
      "{count, plural, =0 {No se ha enviado ninguna notificación} other {# notificaciones enviadas} one {# notificación enviada}}",
    kinds: {
      organisation: "{organisation}",
      automation: "Automatizaciones de {organisation}",
      hr_system: "Sistema de RR. HH. de {organisation}",
      chat: "{name} de {organisation}",
      calendar: "Su suscripción al calendario con {organisation}",
      ai_service: "Servicio de IA: {name}",
    },
    organisation: {
      member: "Eres miembro.",
      learner: "Estás estudiando allí.",
    },
    ai: {
      platform: "Para la IA de la plataforma.",
      organisation: "Para la IA de su organización.",
    },
    automations:
      "{count, plural, other {# automatizaciones reciben eventos relacionados con personas.} one {# automatización recibe eventos relacionados con personas.}}",
    notified: {
      notice: "Comunicado mediante un aviso a sus administradores",
      event: "Comunicado automáticamente",
      not_automatic: "No se comunica automáticamente",
    },
    notAutomaticHint:
      "La Academy no puede informar a los sistemas propios de su organización ni a su propio calendario: la notificación enviada a su organización le solicita que lo haga. Los servicios de IA no conservan nada más allá de responder, según sus condiciones.",
    none: "Nadie por el momento.",
    notices: "Notificaciones enviadas",
    changes: {
      rectified: "Rectificación",
      erased: "Supresión",
      restricted: "Restricción",
      restriction_lifted: "Restricción levantada",
    },
    noticeLine: "{change}: {organisation}, {date}",
    platform: "El equipo de la plataforma",
  },
} satisfies Widen<typeof en>;
