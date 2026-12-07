/** The mail texts in es, part 1 of 2 (the parts in the order the language lists them). */
import { purposeName, statementActionName, supportActionName, supportAdminActionName } from "./names.js";
import type { Lang } from "./types.js";

export const ES_1 = {
  rights_exception: {
    subject: (v) => `${v.organisation} continúa un tratamiento de sus datos`,
    intro: (v) =>
      `Ha limitado el tratamiento de sus datos. ${v.organisation} ha registrado una excepción para ${purposeName("es", v.topic)}: este tratamiento continúa pese a la limitación (art. 18, apdo. 2, del RGPD). Motivo indicado:`,
    button: "Ver mis datos",
    expiry: "Todo lo demás que abarca su limitación sigue limitado.",
    ignore:
      "Recibe este correo porque ha limitado el tratamiento de sus datos. Si no está de acuerdo, indíquelo, por ejemplo en un ticket de soporte.",
  },
  rights_lift_announced: {
    subject: (v) => `${v.organisation} levantará la limitación de sus datos el ${v.when ?? ""}`,
    intro: (v) =>
      `Ha limitado el tratamiento de sus datos. ${v.organisation} ha examinado su solicitud y levantará la limitación el ${v.when ?? ""}, en cuanto a los tratamientos de los que es responsable (art. 18, apdo. 3, del RGPD). Motivo indicado:`,
    button: "Ver mis datos",
    expiry:
      "Hasta entonces, la limitación se mantiene. Si no está de acuerdo, indíquelo antes de esa fecha; también puede cambiar o levantar usted mismo su limitación en Mi cuenta → Mis datos.",
    ignore: "Recibe este correo porque la ley exige informarle antes de levantar una limitación.",
  },
  notice_received: {
    subject: (v) => `Su denuncia n.º ${v.count ?? ""}: recibida`,
    intro: (v) =>
      `Hemos recibido su denuncia sobre «${v.topic ?? ""}» el ${v.when ?? ""}. ${v.organisation} la revisa y le comunicará su decisión.`,
    button: "Abrir la Academy",
    expiry: "Conserve el número: identifica su denuncia si nos escribe sobre ella.",
    ignore: "Recibe este correo porque denunció un contenido. Si no fue usted, puede ignorarlo.",
  },
  notice_decided: {
    subject: (v) => `Su denuncia n.º ${v.count ?? ""}: decisión`,
    intro: (v) => `${v.organisation} ha decidido sobre su denuncia relativa a «${v.topic ?? ""}» (${v.when ?? ""}).`,
    button: "Pedir una revisión",
    expiry: "Indique el número si nos escribe sobre ello.",
    ignore: "Recibe este correo porque denunció un contenido.",
  },
  statement_of_reasons: {
    subject: (v) => `${v.organisation}: una decisión sobre «${v.topic ?? ""}»`,
    intro: (v) =>
      `${v.organisation} ha ${statementActionName("es", v.inviter)} (${v.when ?? ""}). Estos son los motivos (art. 17 del Reglamento de Servicios Digitales):`,
    button: "Pedir una revisión",
    expiry: "Conserve esta exposición de motivos.",
    ignore: "Recibe este correo porque la decisión le afecta a usted o a su contenido.",
  },
  notice_to_organisation: {
    subject: (v) => `${v.organisation}: nueva denuncia sobre un contenido`,
    intro: (v) =>
      `Alguien denunció un contenido de ${v.organisation} el ${v.when ?? ""}. Revíselo en la Academy y decida qué se hace con él. Si la denuncia sigue abierta después de ${v.count ?? ""} días, decide el equipo de la plataforma.`,
    button: "Ver los contenidos denunciados",
    expiry: "Por privacidad, este correo no incluye los detalles; los verá en la Academy después de iniciar sesión.",
    ignore: "Recibe este correo porque es administrador de su organización en la Academy.",
  },
  support_action: {
    subject: (v) => `${v.organisation}: nuestro soporte ha ${supportActionName("es", v.topic)}`,
    intro: (v) =>
      `El soporte de la plataforma ha ${supportActionName("es", v.topic)} el ${v.when ?? ""} (su cuenta en ${v.organisation}). Le informamos de cada cambio de este tipo, para que note uno que no haya pedido.`,
    button: "Avisar, si no fue usted",
    expiry: "Si lo pidió usted, no hace falta nada más.",
    ignore:
      "Si no lo pidió, avísenos de inmediato con el botón de arriba (inicie sesión, cambie su contraseña, vuelva a configurar su segundo paso). Si no puede iniciar sesión, use el formulario de contacto de nuestro sitio web.",
  },
  support_action_admins: {
    subject: (v) => `${v.organisation}: el soporte de la plataforma actuó en la cuenta de un miembro`,
    intro: (v) =>
      `El ${v.when ?? ""}, el equipo de soporte de la plataforma actuó en la cuenta de ${v.inviter ?? ""} en ${v.organisation}: ${supportAdminActionName("es", v.topic)}. Su organización decide sobre sus personas; informamos a sus administradores globales de cada actuación.`,
    button: "Abrir el registro de auditoría",
    expiry: "El registro de auditoría de su organización conserva la actuación con su referencia.",
    ignore:
      "Recibe este correo porque es administrador global de su organización. Si nadie en su organización lo pidió, responda de inmediato al ticket o presente una queja.",
  },
  unsubscribe: {
    line: "Recibe este correo porque lo ha aceptado. Para dejar de recibirlo, dese de baja con un clic, sin iniciar sesión:",
    link: "Darse de baja",
  },
  companion_news: {
    subject: () => "Su compañero de aprendizaje tiene algo nuevo para usted",
    intro: () =>
      "Su compañero de aprendizaje tiene algo nuevo para usted. Ábralo para verlo; para proteger sus datos, este correo no lo dice.",
    button: "Abrir el compañero",
    expiry: "Recibe como mucho un correo así al día.",
    ignore: "Puede desactivar estos correos en «Lo que el compañero sabe de mí».",
  },
  hr_sync_failed: {
    subject: () => "La sincronización de RR. HH. requiere atención",
    intro: () =>
      "La sincronización de RR. HH. no pudo completarse de forma segura. No se aplicaron los datos de la ejecución fallida. Revise el registro en Administración y cree una nueva vista previa si se solicita.",
    button: "Abrir ajustes de RR. HH.",
    expiry: "Recibirá como máximo una alerta al día hasta que una ejecución termine correctamente.",
    ignore: "Recibe este mensaje como administrador de la organización.",
  },
  purchase_confirmed: {
    subject: (v) => `Su compra: ${v.topic ?? ""}`,
    intro: (v) =>
      `Gracias: ha comprado «${v.topic ?? ""}» a ${v.organisation}. Este correo confirma su compra; consérvelo.`,
    button: "Abrir",
    expiry: "Sus facturas y recibos están en «Compras y facturas».",
    ignore: "Recibe este correo porque ha realizado esta compra.",
  },
  contract_new_version: {
    subject: (v) => `Nueva versión: ${v.topic ?? ""}`,
    intro: (v) =>
      `«${v.topic ?? ""}» entre ${v.organisation} y nosotros tiene una nueva versión. Entra en vigor el ${v.when ?? ""}. Léala y acéptela en Organización → Contratos.`,
    button: "Abrir los contratos",
    expiry: "Hasta entonces puede resolver el contrato en su lugar (Condiciones para organizaciones, § 14).",
    ignore: "Recibe este correo como administrador global de la organización.",
  },
  contract_to_accept: {
    subject: (v) => `Por aceptar: ${v.topic ?? ""}`,
    intro: (v) =>
      `${v.organisation} usa la Academy según «${v.topic ?? ""}». Un administrador global lo acepta en Organización → Contratos.`,
    button: "Abrir los contratos",
    expiry: "Vender a través del marketplace requiere haber aceptado las Condiciones para organizaciones.",
    ignore: "Recibe este correo como administrador global de la organización.",
  },
  restriction_notice: {
    subject: (v) => `Una decisión sobre ${v.organisation}: ${v.topic ?? ""}`,
    intro: (v) =>
      `Hemos tomado una decisión sobre ${v.organisation}: ${v.topic ?? ""}, a partir del ${v.when ?? ""}. Estos son nuestros motivos:`,
    button: "Responder o reclamar",
    expiry: "Puede aclarar los hechos y reclamar contra la decisión; respondemos en 14 días.",
    ignore: "Recibe este correo como administrador global de la organización (Condiciones para organizaciones, § 12).",
  },
  restriction_lifted: {
    subject: (v) => `Levantada: ${v.topic ?? ""}`,
    intro: (v) => `Hemos levantado nuestra decisión sobre ${v.organisation}: ${v.topic ?? ""}.`,
    button: "Abrir los contratos",
    expiry: "No cambia nada más.",
    ignore: "Recibe este correo como administrador global de la organización.",
  },
  mascot_block_lifted: {
    subject: (v) => `Bloqueo levantado: ${v.topic ?? ""}`,
    intro: (v) =>
      `Hemos levantado nuestro bloqueo de la mascota de ${v.organisation}: ${v.topic ?? ""}. Las personas de su organización la ven de nuevo tal como usted la configuró.`,
    button: "Abrir la mascota",
    expiry: "No cambia nada más.",
    ignore: "Recibe este correo como administrador global de la organización.",
  },
  organisation_erasure_notice: {
    subject: (v) => `${v.organisation} se eliminará el ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} ha dejado la Academy y el plazo para recuperar sus datos ha terminado. El ${v.when ?? ""} eliminamos la organización con todos sus datos: las cuentas de sus miembros, los cursos, los medios, los justificantes y la configuración. Los vídeos de IA que la Academy creó en HeyGen o Synthesia, y los contextos de LiveAvatar, se eliminan allí en la medida en que su API lo permite.`,
    button: "Exportar los datos ahora",
    expiry:
      "Hasta entonces puede iniciar sesión y exportarlo todo en Organización → Contratos. Las facturas y los justificantes de pago que la ley nos obliga a conservar se conservan durante ese plazo.",
    ignore:
      "Recibe este correo como administrador global de la organización (Condiciones para organizaciones, § 11 y § 16).",
  },
  marketplace_terms_changed: {
    subject: (v) => `${v.organisation}: las condiciones del marketplace cambian el ${v.when ?? ""}`,
    intro: (v) =>
      `Las condiciones de venta a través del marketplace de la plataforma cambian para ${v.organisation}. El cambio entra en vigor el ${v.when ?? ""} y se aplica a las ventas realizadas a partir de entonces. Qué cambia:`,
    button: "Abrir ventas y pagos",
    expiry:
      "Hasta entonces puede dejar de vender a través del marketplace o resolver las Condiciones para organizaciones con efecto desde el cambio (§ 14).",
    ignore: "Recibe este correo como administrador global de la organización.",
  },
  marketplace_terms_withdrawn: {
    subject: (v) => `${v.organisation}: se retira el cambio anunciado de las condiciones del marketplace`,
    intro: (v) =>
      `El cambio de las condiciones del marketplace que anunciamos para ${v.organisation}, con efecto el ${v.when ?? ""}, no se producirá. Sus condiciones siguen igual.`,
    button: "Abrir ventas y pagos",
    expiry: "Nada cambia para sus ventas.",
    ignore: "Recibe este correo como administrador global de la organización.",
  },
  organisation_erased: {
    subject: (v) => `${v.organisation} ha sido eliminada`,
    intro: (v) =>
      `Hemos eliminado ${v.organisation} de la Academy el ${v.when ?? ""}, con sus datos, sus archivos y las cuentas de sus miembros.`,
    button: "Abrir la Academy",
    expiry:
      "Las facturas y los justificantes de pago que la ley nos obliga a conservar se conservan durante ese plazo. Lo que HeyGen o Synthesia no pudieron eliminar a través de su API permanece en su cuenta allí hasta que usted lo elimine.",
    ignore:
      "Recibe este correo como antiguo administrador global de la organización; confirma la eliminación (Condiciones para organizaciones, § 11, apdo. 3).",
  },
  export_ready: {
    subject: (v) => `La exportación de ${v.organisation} está lista`,
    intro: (v) =>
      `La exportación de todos los datos de ${v.organisation} en la Academy está lista para descargar. Estará disponible hasta el ${v.when ?? ""}.`,
    button: "Descargar la exportación",
    expiry: "Guárdela en un lugar seguro: contiene datos personales de sus miembros.",
    ignore: "Recibe este correo porque solicitó la exportación.",
  },
  maintenance_announced: {
    subject: (v) => `Mantenimiento previsto de la Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `El ${v.when ?? ""} realizamos el mantenimiento de la Academy. Durante ese tiempo no está disponible: no podrá iniciar sesión, y todas las personas con sesión iniciada se desconectan automáticamente al comenzar el mantenimiento.`,
    button: "Abrir la Academy",
    expiry: "Le escribiremos si cambia la fecha. Si terminamos antes, podrá volver a iniciar sesión de inmediato.",
    ignore:
      "Recibe este correo porque tiene una cuenta en la Academy. Los avisos sobre el funcionamiento del servicio le llegan con independencia de su configuración de notificaciones.",
  },
  maintenance_changed: {
    subject: (v) => `Nueva fecha para el mantenimiento de la Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `Hemos cambiado la fecha del mantenimiento de la Academy que le anunciamos. Ahora tendrá lugar el ${v.when ?? ""}. Durante ese tiempo la Academy no está disponible, y todas las personas con sesión iniciada se desconectan automáticamente al comenzar.`,
    button: "Abrir la Academy",
    expiry: "Le escribiremos si cambia la fecha. Si terminamos antes, podrá volver a iniciar sesión de inmediato.",
    ignore:
      "Recibe este correo porque tiene una cuenta en la Academy. Los avisos sobre el funcionamiento del servicio le llegan con independencia de su configuración de notificaciones.",
  },
  maintenance_cancelled: {
    subject: () => "Mantenimiento de la Academy cancelado",
    intro: (v) =>
      `El mantenimiento de la Academy previsto para el ${v.when ?? ""} no se realizará. Puede usar la Academy como siempre.`,
    button: "Abrir la Academy",
    expiry: "Nada más cambia.",
    ignore:
      "Recibe este correo porque tiene una cuenta en la Academy. Los avisos sobre el funcionamiento del servicio le llegan con independencia de su configuración de notificaciones.",
  },
  maintenance_live_affected: {
    subject: (v) => `Su sesión en directo y el mantenimiento de la Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `El ${v.when ?? ""} se realiza el mantenimiento de la Academy. Estas sesiones en directo en las que participa coinciden con ese periodo, y su sala en directo no estará disponible entonces:`,
    button: "Abrir la Academy",
    expiry: "Le escribiremos de nuevo si cambia el horario del mantenimiento.",
    ignore:
      "Recibe este correo porque dirige estas sesiones, presenta en ellas o participa en ellas. Los avisos sobre el funcionamiento del servicio le llegan independientemente de su configuración de notificaciones.",
  },
  maintenance: {
    save: (start) =>
      `Guarde su trabajo a tiempo y cierre la sesión antes de las ${start}. Lo que no esté guardado al comenzar el mantenimiento (un texto abierto en el editor, una respuesta en una prueba, una conversación en curso) se pierde.`,
    courses:
      "Los cursos que se están generando se detienen y continúan solos después; los nuevos comienzan tras el mantenimiento.",
    lab: "El estado de su entorno de laboratorio se guarda al comenzar el mantenimiento.",
    live: "Las sesiones y citas en directo de ese periodo no tendrán lugar.",
    liveHost:
      "Usted dirige o presenta al menos una de ellas: muévala a otro momento o cancélela, para que los participantes lo sepan a tiempo. La Academy les avisará entonces.",
    liveGuest:
      "Quien dirige la sesión decide si se traslada; la Academy le avisará si es así. Mientras tanto, tenga en cuenta el mantenimiento en su planificación.",
    payments: "Durante ese tiempo no es posible realizar pagos.",
    note: (n) => `Del equipo de la Academy: ${n}`,
  },
  hello: (n) => `Hola, ${n}:`,
  fallback: "Si el botón no funciona, copie este enlace en su navegador:",
  replyByMail: "Responda a este correo para contestar en el ticket; escriba encima del texto citado.",
  calendar: {
    attached: "La entrada de calendario va adjunta; su calendario la actualiza si algo cambia.",
    outlook: "La cita está en su calendario de Outlook.",
    removed: "El archivo de calendario adjunto quita la cita de su calendario.",
    removed_outlook: "La cita se ha quitado de su calendario de Outlook.",
  },
  rescheduled: {
    subject: (v) => `Modificada: ${v.topic ?? ""}`,
    intro: (v) => `«${v.topic ?? ""}» con ${v.organisation} ha cambiado. Ahora tiene lugar el ${v.when ?? ""}.`,
    button: "Abrir la sesión",
    expiry: "Su inscripción se mantiene.",
    ignore: "Recibe este correo porque está inscrito.",
  },
  mentoring_booked: {
    subject: (v) => `Mentoría reservada: ${v.when ?? ""}`,
    intro: (v) =>
      `Hay una cita de mentoría con ${v.inviter ?? ""} reservada para el ${v.when ?? ""}${v.topic ? `: «${v.topic}»` : "."}`,
    button: "Abrir la mentoría",
    expiry: "A la hora de inicio, el enlace le lleva a la llamada.",
    ignore: "¿No puede? Cancele la cita en el espacio de mentoría.",
  },
  mentoring_cancelled: {
    subject: (v) => `Mentoría cancelada: ${v.when ?? ""}`,
    intro: (v) => `La cita de mentoría con ${v.inviter ?? ""} el ${v.when ?? ""} se ha cancelado.`,
    button: "Abrir la mentoría",
    expiry: "Puede reservar una nueva cita en el espacio.",
    ignore: "Recibe este correo porque la cita era suya.",
  },
  magic: {
    subject: (v) => `Su enlace para entrar en ${v.organisation}`,
    intro: (v) => `Haga clic en el botón para entrar en ${v.organisation}. No necesita contraseña.`,
    button: "Entrar",
    expiry: "El enlace funciona una sola vez y caduca en 15 minutos.",
    ignore: "Si no lo ha pedido, puede ignorar este correo.",
  },
  reset: {
    subject: () => "Elija una contraseña nueva",
    intro: (v) => `Alguien (esperamos que usted) ha pedido restablecer su contraseña de ${v.organisation}.`,
    button: "Elegir una contraseña nueva",
    expiry: "El enlace funciona una sola vez y caduca en 1 hora.",
    ignore: "Si no lo ha pedido, ignore este correo: su contraseña no cambia.",
  },
  invite: {
    subject: (v) => `Le han invitado a ${v.organisation}`,
    intro: (v) => `${v.inviter ?? "Su organización"} le ha invitado a aprender con ${v.organisation} en Academy.`,
    button: "Aceptar la invitación",
    expiry: "La invitación es válida durante 7 días.",
    ignore: "Si no esperaba esta invitación, puede ignorar este correo.",
  },
  message: {
    subject: (v) => `Nuevo mensaje de ${v.inviter ?? v.organisation}`,
    intro: (v) => `${v.inviter ?? "Alguien"} le ha escrito en ${v.organisation}${v.topic ? `: «${v.topic}»` : "."}`,
    button: "Leer el mensaje",
    expiry: "Responda en Academy: las respuestas a este correo no llegan.",
    ignore: "Recibe un correo por conversación hasta que la haya leído.",
  },
  registered: {
    subject: (v) => `Está inscrito: ${v.topic ?? ""}`,
    intro: (v) => `Está inscrito en «${v.topic ?? ""}» con ${v.organisation} el ${v.when ?? ""}.`,
    button: "Abrir la sesión",
    expiry: "Desde la hora de inicio, el enlace le lleva a la sesión; antes, a su página de espera.",
    ignore: "¿No puede asistir? Cancele su inscripción en la página de la sesión.",
  },
  sso_expiry: {
    subject: (v) => `Inicio de sesión de empresa de ${v.organisation}: el secreto de cliente caduca el ${v.when ?? ""}`,
    intro: (v) =>
      `El secreto de cliente del inicio de sesión de empresa «${v.topic ?? ""}» de ${v.organisation} caduca el ${v.when ?? ""}. Después, su personal ya no podrá iniciar sesión con su cuenta de empresa. Cree un secreto nuevo en el registro de su aplicación e introdúzcalo en Administración → Inicio de sesión.`,
    button: "Abrir el inicio de sesión",
    expiry: "Recibe este aviso una vez por secreto.",
    ignore: "Lo recibe como administrador de la organización.",
  },
  webhook_paused: {
    subject: (v) => `${v.organisation}: se ha pausado un webhook`,
    intro: (v) =>
      `Los envíos al webhook ${v.topic ?? ""} de ${v.organisation} fallaron durante tres días, así que la plataforma lo ha pausado. Ya no se pone nada en cola para él. Revise el servidor receptor y vuelva a activar el webhook en Administración → Integraciones → Webhooks; allí puede reenviar los envíos fallidos.`,
    button: "Abrir los webhooks",
    expiry: "Recibe este aviso una vez cada vez que se pausa.",
    ignore: "Lo recibe como administrador de la organización.",
  },
} satisfies Partial<Lang>;
