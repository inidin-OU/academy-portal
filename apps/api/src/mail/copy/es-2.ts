/** The mail texts in es, part 2 of 2 (the parts in the order the language lists them). */
import type { Lang } from "./types.js";

/** Spanish subjects, messages and action labels for training, plan administration and account events. */
export const ES_2 = {
  training_assigned: {
    subject: (v) => `Formación obligatoria: ${v.topic ?? ""} antes del ${v.when ?? ""}`,
    intro: (v) => `${v.organisation} le pide completar la formación «${v.topic ?? ""}» antes del ${v.when ?? ""}.`,
    button: "Empezar la formación",
    expiry: "Se lo recordaremos antes de que venza el plazo.",
    ignore: "Recibe este correo porque forma parte de un equipo de su organización que exige esta formación.",
  },
  training_suggested: {
    subject: (v) => `Formación recomendada: ${v.topic ?? ""}`,
    intro: (v) => `${v.organisation} le recomienda la formación «${v.topic ?? ""}». Es opcional.`,
    button: "Abrir la formación",
    expiry: "Las formaciones opcionales no tienen recordatorios.",
    ignore: "Recibe este correo porque forma parte de un equipo de su organización.",
  },
  training_due: {
    subject: (v) => `Recordatorio: ${v.topic ?? ""} vence el ${v.when ?? ""}`,
    intro: (v) =>
      `Su formación obligatoria «${v.topic ?? ""}» en ${v.organisation} vence el ${v.when ?? ""}. Complétela a tiempo.`,
    button: "Seguir con la formación",
    expiry: "Los recordatorios terminan en cuanto complete el curso.",
    ignore: "Recibe este correo porque su organización exige esta formación.",
  },
  training_overdue: {
    subject: (v) => `Vencida: ${v.topic ?? ""}`,
    intro: (v) =>
      `Su formación obligatoria «${v.topic ?? ""}» en ${v.organisation} vencía el ${v.when ?? ""}. Complétela lo antes posible.`,
    button: "Completar la formación",
    expiry: "Recibirá este recordatorio cada semana hasta completar la formación.",
    ignore: "Recibe este correo porque su organización exige esta formación.",
  },
  compliance_digest: {
    subject: (v) => `${v.organisation}: ${v.topic ?? "0"} formaciones obligatorias vencidas`,
    intro: (v) =>
      `En ${v.organisation} hay ${v.topic ?? "0"} formaciones obligatorias vencidas. El resumen muestra quién debe hacer todavía cada formación.`,
    button: "Abrir el resumen",
    expiry: "Recibe este resumen los lunes mientras haya formaciones vencidas.",
    ignore: "Lo recibe como administrador de la organización.",
  },
  premium_started: {
    subject: (v) => `${v.organisation}: su suscripción Pro`,
    intro: () =>
      `gracias por contratar Pro. Aquí tiene la confirmación de su contrato con lo que ha contratado; guarde este correo.`,
    button: "Abrir Pro",
    expiry: "Puede cancelar en cualquier momento en «Mi cuenta» → «Contratos»; las condiciones explican cómo.",
    ignore: "Si no contrató Pro, desista con el enlace de arriba o respóndanos.",
  },
  premium_trial_ending: {
    subject: (v) => `${v.organisation}: su prueba gratuita de Pro termina el ${v.when ?? ""}`,
    intro: (v) =>
      `Su prueba gratuita de Pro termina el ${v.when ?? ""}. Después cuesta ${v.topic ?? ""}. Si no quiere continuar, cancele antes; no se cobrará nada.`,
    button: "Abrir Pro",
    expiry: "Cancele en «Mi cuenta» → «Contratos»; las condiciones explican cómo.",
    ignore: "Recibe este correo porque su prueba termina.",
  },
  premium_year_ending: {
    subject: (v) => `${v.organisation}: su primer año de Pro termina el ${v.when ?? ""}`,
    intro: (v) =>
      `Su primer año de Pro termina el ${v.when ?? ""}. Después Pro continúa mensualmente por ${v.topic ?? ""}, cancelable en cualquier momento para el final del mes. Si no quiere continuar, cancele antes del ${v.when ?? ""}.`,
    button: "Abrir Pro",
    expiry: "Cancele en «Mi cuenta» → «Contratos»; las condiciones explican cómo.",
    ignore: "Recibe este correo porque termina el primer año de su plan anual.",
  },
  premium_cancelled: {
    subject: (v) => `${v.organisation}: su cancelación de Pro`,
    intro: (v) =>
      `hemos recibido su cancelación de Pro el ${v.when ?? ""}. Pro termina el ${v.topic ?? ""}; después no se cobrará nada más. Hasta entonces puede usarlo todo y retirar la cancelación en su página de Pro.`,
    button: "Abrir Pro",
    expiry: "Guarde este correo como confirmación de su cancelación.",
    ignore: "Si no canceló, retírela en su página de Pro o respóndanos.",
  },
  premium_withdrawn: {
    subject: (v) => `${v.organisation}: su desistimiento de Pro`,
    intro: (v) =>
      `hemos recibido su desistimiento del contrato Pro el ${v.when ?? ""}. Su suscripción ha terminado.${v.topic ? ` Le devolveremos ${v.topic} en su método de pago en un plazo de 14 días.` : " No se cobró nada."}`,
    button: "Abrir Pro",
    expiry: "Guarde este correo como confirmación de su desistimiento.",
    ignore: "Si no desistió, responda a este correo.",
  },
  premium_review: {
    subject: (v) => `${v.organisation}: hemos recibido su declaración sobre Pro`,
    intro: (v) =>
      `hemos recibido su declaración sobre su contrato Pro el ${v.when ?? ""}. ${v.topic ?? ""} Nuestro equipo la revisará y le contestará.`,
    button: "Abrir Pro",
    expiry: "Guarde este correo como acuse de recibo.",
    ignore: "Si no la envió, responda a este correo.",
  },
  declaration_received: {
    subject: (v) => `${v.organisation}: hemos recibido su declaración`,
    intro: (v) => `Hemos recibido su declaración sobre su contrato el ${v.when ?? ""}. ${v.topic ?? ""}`,
    button: "Abrir compras",
    expiry: "Conserve este correo como acuse de recibo.",
    ignore: "Si no la envió usted, responda a este correo.",
  },
  marketplace_seller_missing: {
    subject: (v) => `${v.organisation}: un pago del marketplace espera sus datos de vendedor`,
    intro: (v) =>
      `${v.organisation} tiene dinero de ventas a través del marketplace de la plataforma, pero el pago espera: los datos de vendedor que necesita la plataforma aún no están completos (o no se ha aceptado la autofacturación). Complételos en Ventas y pagos; el próximo pago lo incluirá.`,
    button: "Abrir datos del vendedor",
    expiry: "Recibe este correo cuando un pago deja fuera a su organización por este motivo.",
    ignore: "Lo recibe como administrador de la organización.",
  },
  plan_change_blocked: {
    subject: (v) => `${v.organisation} — Se ha retirado el cambio de plan programado`,
    intro: (v) =>
      `El complemento ${v.topic ?? ""} sigue necesitando el plan actual. Se han retirado el cambio previsto para el ${v.when ?? ""} y las bajas asociadas.`,
    button: "Revisar el plan y los complementos",
    expiry: "Elija otra fecha o dé de baja el complemento antes de volver a programar el cambio.",
    ignore: "Recibe este mensaje porque administra la organización.",
  },
  plan_usage: {
    subject: (v) => `${v.organisation}: alcanzado el ${v.count ?? 0} % de una cuota`,
    intro: (v) =>
      `${v.organisation} ha alcanzado este mes el ${v.count ?? 0} % de la cuota «${v.topic ?? ""}» de su plan (${v.when ?? ""}). ${(v.count ?? 0) >= 100 ? "El aprendizaje continúa; los nuevos archivos, salas o participantes en directo por encima de la cuota se rechazan hasta que amplíe el plan o libere espacio." : "Todavía no cambia nada; al 100 %, los nuevos archivos, salas o participantes en directo por encima de la cuota se rechazan."}`,
    button: "Abrir plan y uso",
    expiry: "Recibe este aviso una vez al mes por cuota al 80 % y al 100 %.",
    ignore: "Lo recibe como administrador de la organización.",
  },
  beta_plan_ending: {
    subject: (v) =>
      v.count !== undefined
        ? `${v.organisation}: su plan beta termina en ${v.count} días`
        : `${v.organisation}: su plan beta termina el ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} prueba ${v.topic ?? ""} en nuestra beta cerrada. La beta termina el ${v.when ?? ""}. Hasta entonces puede elegir su propio plan en «Plan», también uno más pequeño: sustituye al plan beta de inmediato. Sin plan propio, ${v.organisation} continúa después con Free; no se pierde nada y puede contratar un plan en cualquier momento.`,
    button: "Elegir un plan",
    expiry: "Recibe este mensaje cuando se fija o se cambia el final de la beta, y una vez más una semana antes.",
    ignore: "Lo recibe porque gestiona las finanzas de su organización.",
  },
  pro_monthly: {
    subject: (v) => `${v.organisation}: su mes de aprendizaje`,
    intro: () => `aquí tiene su aprendizaje de un vistazo:`,
    button: "Abrir mi análisis",
    expiry: "Recibe este mensaje una vez al mes porque activó el informe mensual.",
    ignore: "Puede desactivarlo en Mi análisis.",
  },
  account_deletion_scheduled: {
    subject: (v) => `Su cuenta de ${v.organisation} se eliminará`,
    intro: (v) =>
      `Como ha solicitado, su cuenta en ${v.organisation} queda desactivada: se ha cerrado su sesión en todas partes y no puede iniciar sesión. Se eliminará definitivamente, con todo su contenido, el ${v.when ?? ""}.`,
    button: "Conservar mi cuenta",
    expiry: "Hasta entonces, este enlace anula la eliminación una vez. Después, la cuenta no se podrá recuperar.",
    ignore: "Si no ha solicitado eliminar su cuenta, abra el enlace y cambie su contraseña.",
  },
  account_deleted: {
    subject: (v) => `Su cuenta de ${v.organisation} se ha eliminado`,
    intro: (v) =>
      `Como pidió, su cuenta en ${v.organisation} y todo su contenido se han eliminado. Los registros que sus organizaciones deben conservar, como las formaciones obligatorias completadas, se mantienen sin su nombre.`,
    button: "Ir al sitio web",
    expiry: "Puede crear una cuenta nueva cuando quiera.",
    ignore: "Si no ha eliminado su cuenta, contacte con nosotros de inmediato.",
  },
  account_inactive: {
    subject: (v) => `Su cuenta de ${v.organisation} se eliminará el ${v.when ?? ""}`,
    intro: (v) =>
      `Nadie ha iniciado sesión en su cuenta de ${v.organisation} desde hace casi dos años. Las cuentas gratuitas que no se usan durante 24 meses se eliminan con todo su contenido. Si no inicia sesión, eliminaremos la suya el ${v.when ?? ""}.`,
    button: "Iniciar sesión para conservarla",
    expiry:
      "Basta con iniciar sesión una vez: los 24 meses empiezan de nuevo. Los documentos que la ley nos obliga a conservar, como las facturas, se conservan durante ese plazo.",
    ignore: "Si ya no necesita la cuenta, no tiene que hacer nada.",
  },
  account_inactive_erased: {
    subject: (v) => `Su cuenta de ${v.organisation} se ha eliminado`,
    intro: (v) =>
      `Nadie inició sesión en su cuenta de ${v.organisation} durante 24 meses. Como le avisamos hace 30 días, la hemos eliminado con todo su contenido. Los registros que sus organizaciones deben conservar, como las formaciones obligatorias completadas, se mantienen sin su nombre.`,
    button: "Ir al sitio web",
    expiry:
      "Puede crear una cuenta nueva cuando quiera. Las facturas que la ley nos obliga a conservar se conservan durante ese plazo.",
    ignore: "Recibe este correo porque la cuenta se creó con esta dirección.",
  },
  passkey_added: {
    subject: (v) => `Nueva llave de acceso para su cuenta en ${v.organisation}`,
    intro: (v) =>
      `Se acaba de añadir una nueva llave de acceso, «${v.topic ?? ""}», a su cuenta en ${v.organisation}. Con ella inicia sesión en ese dispositivo con su huella, su cara o el PIN del dispositivo.`,
    button: "Ver sus llaves de acceso",
    expiry: "Sus otras llaves de acceso siguen funcionando.",
    ignore: "¿No fue usted? Quite la llave de acceso enseguida en Mi cuenta → Seguridad y cambie su contraseña.",
  },
  device_paired: {
    subject: (v) => `Nuevo dispositivo conectado a su cuenta en ${v.organisation}`,
    intro: (v) =>
      `La aplicación Learning Companion en «${v.topic ?? ""}» se acaba de conectar a su cuenta en ${v.organisation}. Ahora puede mostrar sus cursos, mensajes y citas en ese dispositivo.`,
    button: "Ver sus dispositivos",
    expiry: "Sus otros dispositivos siguen conectados.",
    ignore: "¿No fue usted? Desconecte el dispositivo enseguida en Mi cuenta → Dispositivos y cambie su contraseña.",
  },
  email_change_confirm: {
    subject: (v) => `Confirme su nueva dirección de correo en ${v.organisation}`,
    intro: (v) =>
      `Ha pedido iniciar sesión en ${v.organisation} con ${v.topic ?? "esta dirección"} a partir de ahora. Confírmelo con el botón de abajo mientras tiene la sesión iniciada en su cuenta. Hasta entonces, su dirección anterior sigue igual.`,
    button: "Confirmar la dirección",
    expiry:
      "El enlace funciona una sola vez, durante 24 horas, y solo con la sesión iniciada en la cuenta que lo pidió.",
    ignore: "Si no lo pidió usted, ignore este correo: no cambia nada.",
  },
  email_change_taken: {
    subject: (v) => `Alguien quiso usar esta dirección de correo en ${v.organisation}`,
    intro: (v) =>
      `Una persona con la sesión iniciada en una cuenta de ${v.organisation} pidió iniciar sesión con esta dirección a partir de ahora. Esta dirección ya tiene una cuenta en ${v.organisation}, así que no se cambió nada.`,
    button: "Iniciar sesión",
    expiry: "Si fue usted: inicie sesión con esta dirección, o elimine primero esa otra cuenta y vuelva a pedirlo.",
    ignore: "Si no fue usted, no tiene que hacer nada; su cuenta sigue igual.",
  },
  email_change_notice: {
    subject: (v) => `Se cambió la dirección de correo de su cuenta en ${v.organisation}`,
    intro: (v) =>
      `La dirección con la que inicia sesión en ${v.organisation} se acaba de cambiar a ${v.topic ?? ""}, con confirmación desde la nueva dirección. Si no fue usted, responda enseguida a este correo o escríbanos${v.inviter ? ` a ${v.inviter}` : ""}: comprobamos que es usted y restablecemos su dirección.`,
    button: "Escribirnos",
    expiry:
      "Se cerró la sesión en sus dispositivos. A partir de ahora inicia sesión con la nueva dirección; esta ya no recibe correos sobre la cuenta.",
    ignore: "Si fue usted, no tiene que hacer nada más.",
  },
  email_changed: {
    subject: (v) => `Su dirección de correo en ${v.organisation} ha cambiado`,
    intro: (v) =>
      `${v.inviter ?? "Un administrador"} cambió la dirección de correo con la que inicia sesión en ${v.organisation}. Ahora es ${v.topic ?? ""}; su contraseña sigue igual.`,
    button: "Iniciar sesión",
    expiry: "Se cerró la sesión en sus dispositivos.",
    ignore: "Si no lo esperaba, contacte de inmediato con los administradores de su organización.",
  },
  voucher: {
    subject: (v) => `Un vale de ${v.organisation}`,
    intro: (v) =>
      `${v.organisation} le regala un vale para su próxima reserva. Su código: ${v.topic ?? ""}${v.when ? ` (válido hasta el ${v.when})` : ""}. Introdúzcalo al reservar; también lo encuentra en Mi aprendizaje.`,
    button: "Ver las ofertas",
    expiry: "El vale es solo para usted.",
    ignore: "Recibe este correo porque aceptó mensajes de esta organización. Puede retirarlo en Mi aprendizaje.",
  },
  platform_invite: {
    subject: (v) => `Invitación al equipo de ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Un administrador"} le ha añadido al equipo que gestiona ${v.organisation}${v.topic ? ` como ${v.topic}` : ""}. Elija una contraseña para iniciar sesión.`,
    button: "Elegir contraseña",
    expiry: "El enlace funciona una vez y caduca en 24 horas.",
    ignore: "Si no lo esperaba, puede ignorar este correo: sin el enlace no pasa nada.",
  },
  course_sources_changed: {
    subject: (v) => `Las fuentes de «${v.topic ?? ""}» han cambiado`,
    intro: (v) =>
      `Algunos documentos a partir de los que se redactaron lecciones de «${v.topic ?? ""}» en ${v.organisation} han cambiado o se han eliminado (${v.count ?? 1} ${v.count === 1 ? "lección" : "lecciones"}). Revíselas, haga que se redacten de nuevo o confirme que siguen vigentes.`,
    button: "Revisar el curso",
    expiry: "El aviso se cierra cuando cada lección marcada esté actualizada o confirmada.",
    ignore: "Recibe este correo porque se ocupa de este curso.",
  },
  knowledge_upload_decided: {
    subject: (v) =>
      v.when === "approved"
        ? `Su archivo «${v.topic ?? ""}» ha sido aprobado`
        : v.when === "rejected"
          ? `Su archivo «${v.topic ?? ""}» no ha sido aprobado`
          : `Su archivo «${v.topic ?? ""}» ha sido eliminado`,
    intro: (v) =>
      v.when === "approved"
        ? `Un administrador de ${v.organisation} ha aprobado su archivo «${v.topic ?? ""}». Ahora forma parte del conocimiento de la organización.`
        : v.when === "rejected"
          ? `Un administrador de ${v.organisation} no ha aprobado su archivo «${v.topic ?? ""}». Lo que se leyó de él se ha eliminado.`
          : `Nadie en ${v.organisation} decidió sobre su archivo «${v.topic ?? ""}» en 30 días, por lo que lo que se leyó de él se ha eliminado. Puede volver a subirlo.`,
    button: "Ver sus archivos",
    expiry: "El archivo en sí se eliminó justo después de leerlo.",
    ignore: "Recibe este correo porque subió este archivo.",
  },
  knowledge_uploads_waiting: {
    subject: () => "Hay archivos esperando su decisión",
    intro: (v) =>
      `${v.count ?? 1} ${v.count === 1 ? "archivo subido" : "archivos subidos"} por formadores en ${v.organisation} ${v.count === 1 ? "espera" : "esperan"} a un administrador. Mientras nadie decida, no se usan; después de 30 días se eliminan.`,
    button: "Decidir sobre los archivos",
    expiry: "Recibe esto como máximo una vez al día mientras haya archivos esperando.",
    ignore: "Recibe este correo porque administra esta organización.",
  },
  lms_guests_erasure: {
    subject: (v) => `${v.organisation}: las personas de su plataforma de aprendizaje se eliminarán`,
    intro: (v) =>
      `Desde hoy, las personas que abren un curso de ${v.organisation} desde una plataforma de aprendizaje (cmi5, LTI) son solo invitadas de ese curso y se eliminan después. Las ${v.count ?? ""} personas que sus plataformas de aprendizaje crearon antes en la Academy se eliminarán con su progreso el ${v.when ?? ""}. Sus resultados permanecen en su plataforma de aprendizaje.`,
    button: "Abrir la Academy",
    expiry: "No tiene que hacer nada. Quien quiera conservar su progreso puede crear su propia cuenta de la Academy.",
    ignore: "Recibe este correo porque administra su organización en la Academy.",
  },
  lms_link_request: {
    subject: (v) => `${v.organisation}: solicitud externa – ¿es usted?`,
    intro: (v) =>
      `Alguien ha abierto el curso «${v.topic ?? ""}» de ${v.organisation} desde una plataforma de aprendizaje con el identificador que usted vinculó a su cuenta de la Academy. Solo si fue usted, confírmelo en la Academy en cinco minutos; entonces el curso se abre con su propio progreso. Si no fue usted, elija «No»: el vínculo se bloquea.`,
    button: "Responder en la Academy",
    expiry: "Sin respuesta, el curso se abre como invitado.",
    ignore: "Recibe este correo porque vinculó una plataforma de aprendizaje a su cuenta de la Academy.",
  },
  submission_graded: {
    subject: (v) =>
      v.when === "passed"
        ? `Su entrega «${v.topic ?? ""}» está aprobada`
        : v.when === "failed"
          ? `Su entrega «${v.topic ?? ""}» no está aprobada`
          : `Su entrega «${v.topic ?? ""}» le ha sido devuelta`,
    intro: (v) =>
      v.when === "passed"
        ? `Un formador o una formadora de ${v.organisation} ha calificado su entrega de «${v.topic ?? ""}»: aprobada.`
        : v.when === "failed"
          ? `Un formador o una formadora de ${v.organisation} ha calificado su entrega de «${v.topic ?? ""}»: no aprobada. Puede volver a entregarla en la lección.`
          : `Un formador o una formadora de ${v.organisation} le ha devuelto su entrega de «${v.topic ?? ""}» y pide cambios. Puede volver a entregarla en la lección.`,
    button: "Abrir la lección",
    expiry: "Los comentarios están en la lección, no en este correo.",
    ignore: "Puede desactivar estos correos en Mi cuenta → Notificaciones y calendario.",
  },
  cancelled: {
    subject: (v) => `Cancelada: ${v.topic ?? ""}`,
    intro: (v) => `«${v.topic ?? ""}» con ${v.organisation} el ${v.when ?? ""} se ha cancelado.`,
    button: "Ver las sesiones",
    expiry: "Si ha pagado, la organización le devolverá el importe.",
    ignore: "Recibe este correo porque estaba inscrito.",
  },
  organisation_confirm: {
    subject: (v) => `Confirme su correo para crear ${v.organisation}`,
    intro: (v) =>
      `Ha solicitado crear ${v.organisation} en la Academy. Confirme su dirección de correo: la organización, su cuenta de administrador y su acceso se crean solo entonces.`,
    button: "Confirmar y crear la organización",
    expiry: "El enlace funciona una vez y caduca en 24 horas. Sin él, no se crea nada.",
    ignore: "Si no lo ha solicitado, puede ignorar este correo: sin el enlace no ocurre nada.",
  },
  welcome: {
    subject: (v) => `Confirme su correo para ${v.organisation}`,
    intro: (v) =>
      `¡Le damos la bienvenida a ${v.organisation}! Confirme su correo y elija una contraseña; después podrá buscar cursos y empezar a aprender.`,
    button: "Confirmar y elegir contraseña",
    expiry: "El enlace funciona una vez y caduca en 24 horas.",
    ignore: "Si no se ha registrado, ignore este correo: sin el enlace no pasa nada.",
  },
} satisfies Partial<Lang>;
