// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/ai-functions";
import type { Widen } from "../../types";

export default {
  switches: {
    title: "Funciones de IA que evalúan a los usuarios",
    intro:
      "Estas funciones de IA estiman el nivel de una persona u ofrecen comentarios sobre su uso del idioma. La evaluación inicial y los comentarios sobre el idioma permanecen activados hasta que usted los desactive aquí. Las pruebas de aprendizaje permanecen desactivadas hasta que usted las active tras una confirmación. Mientras una función esté desactivada, nadie de su organización podrá utilizarla, y el portal la ocultará.",
    placement: "Evaluación inicial",
    placementHint:
      "Evalúa el nivel lingüístico de una persona a partir de una breve conversación, así como su nivel en relación con un objetivo de aprendizaje a partir de un breve cuestionario.",
    evidence: "Evidencia de aprendizaje",
    evidenceHint:
      "Registra lo que una persona ha logrado en una sesión de práctica lingüística. Cuando se acumulan suficientes pruebas, su nivel en el programa de aprendizaje de idiomas aumenta. Solo se registra para quienes lo activan por sí mismas en el programa, y nunca se muestra a nadie más. Desactivado: las sesiones finalizan únicamente con un resumen.",
    language_feedback: "Comentarios sobre el idioma",
    language_feedbackHint:
      "Comentarios sobre las respuestas orales a las tareas de expresión oral, sobre la pronunciación de una frase y tras una conversación en el idioma.",
    on: "Activado",
    off: "Desactivado",
    note: "Los usuarios gratuitos de la plataforma que realizan sus cursos utilizan la IA de la plataforma; estos ajustes no se aplican a ellos. No constituye asesoramiento jurídico: en el manual se describe si una función se considera de alto riesgo según el Reglamento de IA de la UE.",
  },
  evidence: {
    title: "Activar la evidencia de aprendizaje",
    intro:
      "La evidencia de aprendizaje evalúa a las personas de forma automática y continuada, lo que constituye elaboración de perfiles (art. 4.4 del RGPD). Antes de activarla, su organización documenta por qué la usa, con qué base jurídica y cómo clasifica el riesgo, incluido si el Reglamento de IA de la UE la considera de alto riesgo en su caso y si es necesaria una evaluación de impacto relativa a la protección de datos (art. 35 del RGPD). El resultado solo puede servir para la propia práctica de la persona, nunca para el acceso, las calificaciones o las decisiones sobre su empleo. Esto no constituye asesoramiento jurídico.",
    confirm:
      "Confirmo que nuestra organización ha documentado la finalidad, la base jurídica y la clasificación de riesgo de la evidencia de aprendizaje.",
    note: "Dónde se documenta",
    noteHint:
      "Por ejemplo: registro de actividades de tratamiento, entrada n.º 12; evaluación de riesgos de 3 de noviembre de 2026. Al menos 10 caracteres. Se almacena junto al interruptor y en el registro de auditoría.",
    switchOn: "Activar",
    documented: "Documentado: {note} (confirmado por {name} el {date})",
    someone: "un administrador",
  },
  staffEstimate: {
    title: "Estimaciones de aprendizaje en la matriz de competencias",
    intro:
      "A partir de las respuestas a los cuestionarios y de la práctica, el modelo de aprendizaje estima en qué medida cada persona domina una competencia. Los demás solo ven la parte que no ha sido redactada ni evaluada por la IA: los administradores y el departamento de RR. HH. en la matriz de competencias, los responsables en el caso de su propio equipo, los formadores como media en los análisis del curso y su organización en sus exportaciones. Permanece activada hasta que usted la desactive, pero los demás solo la ven una vez que un administrador o el departamento de RR. HH. confirme que su organización no la utiliza para evaluar el rendimiento de su personal. Cada persona siempre ve su propia estimación.",
    shown: "Visible para administradores, RR. HH., responsables y formadores. Confirmado por {name} el {date}.",
    unconfirmed: "Activo, pero aún no se muestra: nadie ha confirmado su finalidad.",
    off: "Desactivado: nadie lo ve excepto la persona.",
    confirm:
      "Confirmo que nuestra organización no utiliza la estimación de aprendizaje para evaluar el rendimiento o el comportamiento de su personal, ni para tomar decisiones sobre su empleo (Ley de IA de la UE, anexo III, n.º 4, letra b)). Su única finalidad es facilitar su aprendizaje.",
    confirmHint:
      "Su confirmación se registra junto al interruptor y en el registro de auditoría, con su nombre y la hora.",
    show: "Confirmar y mostrar",
    switchOff: "Desactivar",
    someone: "un administrador",
    note: "Al desactivarlo, las estimaciones se ocultan para todos menos para la persona; no se eliminan y el plan de aprendizaje sigue usándolas. No constituye asesoramiento jurídico.",
  },
  inform: {
    title: "Informe a sus empleados",
    picked:
      "{count, plural, other {Texto para sus empleados: # funciones} one {Texto para sus empleados: #.ª función}}",
    intro:
      "Informe a las personas antes de que utilicen funciones de IA en el trabajo (Reglamento de IA de la UE, art. 26, apartado 7, cuando sea aplicable). Este texto se ha elaborado a partir de las fichas de sistema del manual y enumera, para cada función, qué trata y quién lo recibe: los proveedores que ha conectado. Marque lo que utiliza su organización, indique a quién pueden dirigirse las personas y, a continuación, copie el texto y adáptelo. No constituye asesoramiento jurídico.",
    include: "Funciones incluidas",
    switchedOff: "Desactivado",
    contact: "A quién pueden dirigirse las personas o a quién pueden comunicar su oposición",
    contactPlaceholder: "p. ej., el equipo de RR. HH., hr@example.com",
    textLabel: "Texto para copiar",
    copy: "Copiar texto",
    copied: "Copiado.",
    text: {
      heading: "La IA en nuestra plataforma de aprendizaje",
      intro: "Nuestra organización utiliza estas funciones de IA en su plataforma de aprendizaje:",
      item: "{name}: {does} Responde: {serves}.",
      processing: "Datos: {data}. Destinatarios: {recipients}.",
      recipientsLocal: "Nadie ajeno a la plataforma de aprendizaje; esta se ejecuta en su propio servidor",
      recipientsNone: "Aún no hay ningún proveedor: no hay ninguno conectado para ello",
      recipientsUnknown: "los proveedores con los que nos hemos conectado para ello",
      ownServer: "nuestro propio servidor de IA",
      processor:
        "La plataforma la gestiona para nosotros {company}, en calidad de encargado del tratamiento. Los proveedores mencionados anteriormente tratan los datos conforme a sus propias condiciones de tratamiento; sus avisos de privacidad indican dónde.",
      assesses:
        "La evaluación inicial, la evidencia de aprendizaje y los comentarios sobre el idioma estiman su nivel o comentan su uso del idioma. Son puntos de partida para su propia práctica, no calificaciones: no deciden ningún acceso, ninguna calificación ni nada relacionado con su empleo. La evaluación inicial solo se realiza cuando usted la inicia. La evidencia de aprendizaje solo se registra si usted mismo la activa en el entrenador de idiomas.",
      data: "Todo lo que escribas o digas se envía al proveedor de IA para que te responda. La IA puede equivocarse: revisa las respuestas importantes.",
      contact: "Si tiene preguntas o no está de acuerdo con alguna función de IA: {contact}.",
      contactMissing: "[a quién preguntar]",
      more: "Cada función se describe en la página del manual «Funciones de IA y tarjetas del sistema».",
    },
    data: {
      input: "Lo que escribas o digas",
      conversation: "la conversación",
      course_material: "fragmentos del material del curso",
      companion_notes: "las notas que guarda sobre tu aprendizaje, que puedes consultar y eliminar",
      level_goal: "tu nivel y el objetivo de la sesión",
      weak_topics: "los temas que le resultan difíciles",
      voice: "tu voz",
      speaking_tries: "tus intentos de expresión oral grabados",
      answers: "sus respuestas a cuestionarios y ejercicios de práctica",
      documents: "nuestros documentos de consulta",
      chat_messages: "tus mensajes en Teams o Slack",
      brief_sources: "las instrucciones del autor y las fuentes",
      board_slides: "el tablero o las diapositivas en las que trabaja",
      media_input: "indicaciones, guiones y textos para traducir",
      open_questions: "preguntas que han quedado sin resolver en una sesión en directo",
      lab_workspace: "los correos, citas, contactos y archivos ficticios del laboratorio con los que trabaja",
    },
  },
  serves: {
    organisation: "los proveedores de IA de nuestra organización",
    platform: "Proveedores de IA de la plataforma",
    by_account: "Los proveedores de IA de nuestra organización",
    local: "la propia plataforma de aprendizaje, sin proveedor de IA",
  },
  cards: {
    companion: {
      name: "Asistente de aprendizaje con IA",
      does: "Responde a preguntas sobre cursos y lecciones, ayuda a planificar qué aprender y sugiere cursos.",
    },
    practice: {
      name: "Preguntas de práctica",
      does: "Genera preguntas de práctica sobre los puntos débiles del usuario a partir del material del curso. Las respuestas se comparan con la solución almacenada, no con IA.",
    },
    language_partner: {
      name: "Compañero de idiomas",
      does: "Practica conversaciones en un idioma, por escrito o de forma oral, y resume cada sesión con las nuevas palabras aprendidas.",
    },
    placement: {
      name: "Nivel de idioma",
      does: "Evalúa el nivel lingüístico a partir de una breve conversación y el nivel de motivación para el aprendizaje a partir de un breve cuestionario, solo cuando la persona lo inicia. El resultado determina únicamente su nivel de práctica privada.",
    },
    evidence: {
      name: "Pruebas de aprendizaje",
      does: "Registra lo que has logrado en cada sesión de práctica lingüística. Cuando acumulas suficientes sesiones, tu nivel en el programa de idiomas sube. Solo para quienes lo activan; es privado.",
    },
    language_feedback: {
      name: "Comentarios sobre el lenguaje",
      does: "Proporciona comentarios sobre las respuestas orales a las tareas de expresión oral, sobre la pronunciación de una frase y tras una conversación lingüística.",
    },
    speech: {
      name: "Entrada y salida de voz",
      does: "Transcribe dictados y conversaciones, y lee textos en voz alta.",
    },
    knowledge: {
      name: "Fuentes de conocimiento",
      does: "Lee y clasifica los documentos de la organización, señala contradicciones y permite que el asistente de aprendizaje de IA responda a partir de los documentos que una persona pueda leer.",
    },
    knowledge_bot: {
      name: "Bot de conocimiento en Teams y Slack",
      does: "Responde a preguntas en un chat personal en Microsoft Teams o Slack a partir de las fuentes de conocimiento de la organización.",
    },
    course_factory: {
      name: "Fábrica de cursos",
      does: "Elabora borradores de conjuntos temáticos, esquemas de cursos y lecciones para los autores y los revisa; algunas revisiones las realiza un segundo proveedor de IA. Son las personas quienes deciden qué se publica.",
    },
    creative_assistants: {
      name: "Asistentes para lienzos y diapositivas",
      does: "Sugiere contenido para los lienzos y diapositivas de Creative Space, así como guiones para vídeos de presentación. Puedes aceptar o descartar las sugerencias.",
    },
    live_tutor: {
      name: "Tutor en directo",
      does: "El tutor en directo y el ponente envían el audio del micrófono y el contexto autorizado del curso o de la diapositiva a través de nuestro relé a «OpenAI Realtime». LiveAvatar recibe el discurso generado para renderizar el avatar, no la transmisión del micrófono ni el contexto del curso o de la diapositiva; una respuesta puede seguir conteniendo información personal. La voz utiliza la IA de la organización para sus miembros y la IA de la plataforma para los alumnos gratuitos. Por otra parte, el modelo de texto de la organización redacta respuestas a las preguntas abiertas en directo para su aprobación por parte del moderador.",
    },
    media: {
      name: "Generación de contenidos multimedia",
      does: "Crea imágenes, vídeos con avatares, narraciones y traducciones mediante las cuentas que la organización haya vinculado (por ejemplo, HeyGen, Synthesia, FLUX, DeepL).",
    },
    workplace_agent: {
      name: "Agente del laboratorio de puesto de trabajo",
      does: "Un agente de IA en las sesiones del laboratorio de puesto de trabajo que lee y escribe con herramientas los correos, citas, contactos y archivos ficticios del laboratorio, según le pida el alumno. Solo funciona en una sesión que inicia el alumno, con la IA de la organización que ofrece el curso. Cada llamada se guarda cifrada en el registro de IA del proyecto de laboratorio, que pueden leer el alumno, los editores del proyecto y los formadores de la clase; se elimina con el proyecto.",
    },
    adaptive: {
      name: "Itinerario de aprendizaje adaptativo",
      does: "A partir de las respuestas a los cuestionarios, se evalúa el grado de dominio de cada habilidad por parte de una persona y se sugieren los siguientes contenidos de aprendizaje. Se trata de un modelo estadístico, no de un modelo lingüístico. En el caso de una persona que se oponga a la evaluación de su aprendizaje, no se realiza ninguna estimación y las estimaciones anteriores no se muestran a nadie más.",
    },
  },
} satisfies Widen<typeof en>;
