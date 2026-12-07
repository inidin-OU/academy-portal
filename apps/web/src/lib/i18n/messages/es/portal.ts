// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/portal";
import type { Widen } from "../../types";

export default {
  notes: {
    title: "Mis notas",
    subtitle: "Todas las notas que ha tomado en sus cursos, también en los terminados. Solo usted las ve.",
    search: "Buscar en mis notas",
    course: "Curso",
    allCourses: "Todos los cursos",
    export: "Descargar como Markdown",
    fileName: "mis-notas",
    open: "Abrir en la lección",
    empty: "Aún no hay notas. Tome notas en una lección con «Mis notas» en el panel lateral; todas aparecen aquí.",
    count: "{count, plural, =0 {Ninguna nota coincide} one {# nota} other {# notas}}",
  },
  classes: {
    creative: "Creative Space de la clase",
    openTitle: "Clases abiertas",
    openHint: "Clases públicas de esta organización a las que puede unirse.",
    viaCourse: "Se unió al inscribirse en el curso «{course}».",
    join: "Unirse a la clase",
    title: "Mis clases",
    subtitle: "Las clases a las que pertenece: sus cursos, su progreso en ellos y quién aprende con usted.",
    empty: "Todavía no está en ninguna clase. Su formador u organización le añade a una.",
    youTeach: "Usted enseña",
    teachers: "Con {names}",
    learnerCount: "{count, plural, one {# estudiante} other {# estudiantes}}",
    courseCount: "{count, plural, one {# curso} other {# cursos}}",
    courses: "Cursos de la clase",
    coursesTab: "Cursos",
    peopleTab: "Personas",
    noCourses: "Aún no se han asignado cursos a esta clase.",
    done: "Completado",
    overdue: "Atrasado",
    percent: "{percent} % completado",
    due: "vence el {date}",
    teachersTitle: "Docentes",
    learnersTitle: "Estudiantes ({count})",
    you: "Usted",
    group: {
      title: "Crear un grupo de estudio",
      hint: "Trabaje en equipo en sus cursos: un grupo tiene documentos compartidos y un chat. Las personas que elija se unen al momento.",
      name: "Nombre del grupo",
      defaultName: "Grupo de estudio {name}",
      description: "Grupo de estudio de la clase {name}",
      who: "Quién participa",
      create:
        "{count, plural, =0 {Crear el grupo} one {Crear el grupo con # persona} other {Crear el grupo con # personas}}",
    },
  },
  downloads: {
    title: "Descargas",
    subtitle: "Todos los archivos de sus cursos, sesiones en directo y mentoría, en un solo lugar.",
    empty:
      "Aún no hay archivos. Aquí aparecen los materiales de sus cursos, los archivos compartidos en sesiones en directo en las que participó y los de su mentoría.",
    search: "Buscar archivos",
    from: "Origen",
    allSources: "Todos los orígenes",
    count: "{count, plural, =0 {Ningún archivo coincide} one {# archivo} other {# archivos}}",
    by: "de {name}",
    sources: {
      course: "Curso",
      live: "Sesión en directo",
      mentoring: "Mentoría",
    },
    handouts: {
      title: "Materiales del curso",
      editorHint:
        "Archivos para que los estudiantes del curso los descarguen: hojas de ejercicios, diapositivas en PDF, listas de control. También los encuentran en Descargas.",
      add: "Añadir archivos",
      uploading: "Subiendo … {percent} %",
      none: "Aún no hay materiales.",
      deleteConfirm:
        "¿Desea eliminar «{name}»? Puede recuperar el archivo de la papelera durante 30 días; los administradores, durante 60.",
      tooLarge: "«{name}» supera los 100 MB.",
    },
  },
  courses: {
    title: "Mis cursos",
    search: "Buscar en mis cursos",
    noMatch: "No se ha encontrado ningún curso que coincida con su búsqueda.",
    subtitle:
      "Lo que está aprendiendo, lo que ha terminado y un archivo de los cursos que ya no están abiertos para usted.",
    tabs: {
      active: "En curso",
      done: "Terminados",
      archived: "Archivo",
    },
    empty: {
      active:
        "No hay ningún curso en marcha. Aquí aparecen los cursos que se le asignan o que están abiertos a toda su organización.",
      done: "Aún no ha terminado ningún curso.",
      archived: "El archivo está vacío.",
    },
    notOpen: "Ya no disponible",
    completedOn: "Terminado el {date}",
    lastActive: "Última actividad el {date}",
    notStarted: "Sin empezar",
    notes: "{count, plural, one {# nota} other {# notas}}",
    archiveHint:
      "Estos cursos se archivaron o ya no le están asignados. Sus notas siguen siendo suyas: las encuentra en Notas.",
  },
  agents: {
    title: "Conecte su propio agente de IA",
    intro:
      "Use Claude, Codex, ChatGPT u otro agente de IA compatible con MCP con su Academy: como estudiante, lee sus cursos, notas y mensajes y le ayuda a planificar y aprender; como formador o administrador, crea cursos y lleva su trabajo con usted. El agente funciona con usted, en su dispositivo o en su propia cuenta con su proveedor, y actúa exactamente con sus permisos.",
    address: "Dirección de Academy para su agente (servidor MCP)",
    howClaude:
      "Claude (claude.ai o la aplicación de escritorio): Personalizar → Conectores → Añadir → Añadir conector personalizado, pegue la dirección.",
    howChatGpt:
      "ChatGPT: Configuración → Conectores (modo desarrollador) → Crear, pegue la dirección, inicio de sesión «OAuth».",
    howClaudeCode: "Claude Code en su ordenador: ejecute el comando de abajo.",
    howCodex:
      "Codex (CLI, extensión IDE o aplicación): ejecute primero el primer comando y, a continuación, el segundo, que abrirá la Academy en su navegador para que pueda iniciar sesión.",
    howConsent: "Su agente abre Academy: inicie sesión y haga clic en «Permitir». Eso es todo, sin claves que copiar.",
    connected: "Agentes conectados",
    howTitle: "Cómo conectar un agente",
    howMeta: "Claude, ChatGPT, Claude Code, Codex",
    none: "Aún no hay agentes conectados.",
    since: "conectado el {date}",
    disconnect: "Desconectar",
    disconnectConfirm: "¿Desconectar «{name}»? Pierde el acceso de inmediato.",
    skills: {
      title: "Habilidades para su asistente",
      intro:
        "Las habilidades enseñan a Claude o a Codex cómo trabajar en la Academy para sus funciones: qué pasos seguir, qué preguntarle primero, qué supone un coste. Descargue el paquete para su asistente e instálelo una sola vez; contiene la dirección de la Academy, pero nunca una contraseña ni una clave.",
      yours: "Sus habilidades",
      names: {
        basics: "Conceptos básicos",
        learner: "Formación",
        trainer: "Enseñanza",
        mentor: "Tutoría",
        admin: "Administración",
        hr: "Desarrollo del personal",
        finance: "Finanzas",
      },
      about: {
        basics: "Cómo trabajar en la Academy de forma segura, para todos",
        learner: "cursos, plan, prácticas, laboratorios, certificados y mensajes",
        trainer:
          "cree cursos a partir de su propio material, clases, sesiones en directo y evaluación; construya y siga los kits temáticos de la fábrica de cursos, decida sobre ellos e inicie trabajos",
        mentor: "planes de tutoría, franjas horarias, paquetes y material compartido",
        admin: "perfiles, funciones, equipos, inicio de sesión, integraciones, conocimientos y seguridad",
        hr: "formaciones obligatorias, registros, empleo, competencias y automatización",
        finance: "plan, complementos, ventas, vales y pagos",
      },
      download: {
        claude: "Descargar para Claude",
        codex: "Descargar para Codex",
      },
      version: "Versión {version}",
      updated:
        "Si tus habilidades han cambiado desde la última descarga (nuevos roles o una versión más reciente de Academy), vuelve a descargarlas y sustituye las anteriores.",
      howTitle: "Cómo instalar",
      howMeta: "Claude, Claude Code, Codex",
      claudeTitle: "Claude",
      claudeUpload:
        "Claude (claude.ai o la aplicación de escritorio): Personalizar → Complementos → Añadir → Cargar complemento, y seleccione el archivo descargado «academy-claude.zip» tal y como está.",
      claudeConnect:
        "Abra la pestaña «Conectores» del complemento y conecte «academy». Inicie sesión en la Academy y haga clic en «Permitir».",
      claudeCode:
        "Claude Code: extraiga el archivo en la carpeta .claude/skills de su carpeta de inicio, de modo que exista la carpeta .claude/skills/academy.",
      claudeCodeSignIn:
        "Inicie Claude Code, escriba /mcp, seleccione «academy» e inicie sesión en la Academy desde su navegador.",
      codexTitle: "Codex",
      codexCopy:
        "Descomprima el archivo «academy-codex.zip» y copie las carpetas de «plugins/academy/skills» en la carpeta «.agents/skills» de su carpeta de inicio.",
      codexServer: "Añada la Academy e inicie sesión: ejecute estos dos comandos.",
      codexApp:
        "Si usa la aplicación Codex: en el mercado de complementos de Codex, añada la carpeta descomprimida, reinicie la aplicación e instale el complemento «academy» en la sección Complementos.",
      noCredential:
        "El asistente se conectará con su propia cuenta y solo podrá realizar las acciones que usted puede hacer. Puede desconectarlo en cualquier momento desde «Agentes conectados».",
    },
    appCallback: {
      body: "Ya has iniciado sesión. A partir de aquí, la aplicación de aprendizaje se encarga de todo.",
      notInstalled:
        "Si no ocurre nada, abre la aplicación de aprendizaje en este dispositivo e inicia sesión de nuevo. Esta página no guarda tus datos de inicio de sesión.",
    },
    appPair: {
      title: "Abrir con la aplicación de aprendizaje",
      body: "Este enlace vincula la aplicación Learning Companion con tu cuenta. Escanea el código QR con la app o abre el enlace en el dispositivo donde la tengas instalada.",
      notInstalled:
        "Si no tienes la app en este dispositivo, instala primero Learning Companion. Esta página no almacena el código.",
    },
    scopeAll: "Permisos: todos los que tengas",
    scopeSome: "Permitido: {list}",
    scopeShort: {
      learnRead: "Consulta tu progreso de aprendizaje",
      learnWrite: "aprendizaje para usted",
      messages: "Sus mensajes",
      purchase: "compras",
      voice: "Expresión oral y comprensión auditiva",
    },
    scope: {
      learnRead: "Consulta tu aprendizaje: cursos, lecciones, progreso, notas, clases, citas, Creative Space y grupos",
      learnWrite:
        "«Aprende para ti»: guarda tu progreso y notas, responde cuestionarios, inscríbete en sesiones, trabaja en Creative Space",
      messages: "Lee y escribe mensajes, también con el equipo de la plataforma",
      purchase:
        "inicie compras, que se pagan en la página del proveedor de pagos, y gestione sus suscripciones y vales",
      voice:
        "Hablar y escuchar: dictado, lectura en voz alta y conversaciones de voz; tu voz pasa por nuestros servidores hasta llegar al proveedor de voz",
    },
    privacy:
      "Lo que su agente lee en Academy va a su proveedor (p. ej., Anthropic u OpenAI) según el acuerdo que usted tenga con él. Los agentes sin inicio de sesión pueden usar en su lugar una clave de acceso de abajo.",
    consent: {
      title: "¿Conectar «{name}» a su Academy?",
      titleUnknown: "¿Conectar un agente de IA?",
      as: "Ha iniciado sesión como {name} ({email}).",
      canTitle: "El agente puede",
      canRead: "leer sus cursos, progreso, notas, clases, grupos y mensajes",
      canAct: "actuar en su nombre: p. ej., tomar notas, escribir mensajes, reservar una cita de mentoría",
      sameRights: "nunca más de lo que usted mismo puede hacer",
      nothing: "No se ha concedido ningún permiso. Reinicia la conexión desde tu agente de IA.",
      official:
        "Esta es la aplicación de aprendizaje propia de la Academy. Solo obtiene lo que usted permita aquí, al igual que cualquier otra aplicación.",
      sendsTo: "La respuesta va a: {hosts}",
      warning:
        "Permítalo solo si acaba de añadir usted mismo Academy a su agente de IA. Puede desconectarlo cuando quiera en Mi cuenta → Mis agentes de IA.",
      allow: "Permitir",
      deny: "Rechazar",
      broken: "Este enlace está incompleto. Vuelva a iniciar la conexión en su agente de IA.",
    },
  },
  agenda: {
    title: "Agenda",
    nothing: "Nada pendiente. Aquí aparecen nuevas sesiones en directo, citas de mentoría y mensajes.",
    live: "Directo",
    liveNow: "Ahora en directo",
    mentoring: "Mentoría",
    nextWith: "Próxima cita con {name}: {date}",
    with: "Con {name}",
    tasks: "{count, plural, one {# tarea abierta} other {# tareas abiertas}}",
    unread: "{count, plural, one {# mensaje sin leer} other {# mensajes sin leer}}",
  },
  aiAccess: {
    title: "IA para estudiantes",
    intro:
      "Los estudiantes y mentorizados no traen su propia IA a Academy. Aquí decide si pueden usar IA: el compañero de aprendizaje con IA (chat) y las preguntas de práctica, ambos con los proveedores de IA de su organización. Ambos cuentan para su presupuesto diario de IA. Los formadores, mentores y administradores pueden siempre. El tutor en directo se activa por curso. Sus estudiantes pueden seguir conectando su propio agente de IA desde fuera (Mi cuenta → Mis agentes de IA).",
    toggle: "Ofrecer el compañero de aprendizaje con IA a estudiantes y mentorizados",
    on: "Activado: ven «Compañero de aprendizaje con IA» en el menú, en las lecciones y en las páginas de curso.",
    off: "Desactivado: no ven el compañero de aprendizaje con IA en ningún sitio.",
    notOffered:
      "Su organización no ofrece el compañero de aprendizaje con IA. Puede conectar su propio agente de IA en Mi cuenta → Mis agentes de IA.",
    knowledgeToggle: "Permitir a estudiantes y mentorizados preguntar por el conocimiento de la empresa",
    knowledgeOn:
      "Activado: el compañero de aprendizaje con IA también responde a partir de los documentos que cada uno puede leer.",
    knowledgeOff:
      "Desactivado: solo formadores, mentores y administradores pueden preguntar por el conocimiento de la empresa.",
  },
} satisfies Widen<typeof en>;
