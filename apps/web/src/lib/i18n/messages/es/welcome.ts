// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/welcome";
import type { Widen } from "../../types";

export default {
  skip: "Omitir",
  back: "Atrás",
  next: "Siguiente",
  notSure: "Aún no lo sé: hacer un recorrido",
  done: "Empezar",
  openHelp: "Abrir la ayuda",
  hello: {
    title: "¡Le damos la bienvenida, {name}!",
    admin: "Usted gestiona esta Academy: personas, ajustes, ventas y servicios conectados.",
    adminInternal: "Usted gestiona esta Academy: personas, ajustes y servicios conectados.",
    instructor:
      "Aquí enseña: crea cursos, graba vídeos, imparte sesiones en directo y sigue el progreso de sus estudiantes.",
    learner:
      "Aquí aprende: sus cursos, sesiones en directo, un compañero de aprendizaje con IA y personas con quienes aprender.",
    learnerNoCompanion: "Aquí aprende: sus cursos, sesiones en directo y personas con quienes aprender.",
    intro: "En un minuto le mostramos dónde está todo. Puede omitirlo cuando quiera y volver a abrirlo en Ayuda.",
  },
  notice: {
    title: "Antes de comenzar",
    dialogTitle: "Antes de continuar",
    text: "Por favor, no introduzca información sensible sobre usted u otras personas, por ejemplo sobre salud, religión u opiniones políticas. Esto vale para las conversaciones con el compañero de aprendizaje o el mentor de IA, y para publicaciones, mensajes y tickets.",
    ai: "Lo que escriba en las funciones de IA sale de la Academy y se envía al proveedor de IA que responde, que lo trata en virtud de un acuerdo de tratamiento de datos.",
    privacy: "Lea la política de privacidad",
    understood: "Entiendo",
    continue: "Continuar",
    signOut: "Cerrar sesión",
  },
  goal: {
    title: "¿Qué quiere hacer primero?",
    hint: "Elija una opción: al final le llevamos allí. Todo lo demás puede hacerlo más tarde.",
  },
  about: {
    title: "Un poco sobre usted",
    hint: "Opcional. El compañero de aprendizaje con IA lo usa para ajustar sus explicaciones a su nivel. Puede cambiarlo cuando quiera en Mi cuenta.",
    hintNoCompanion:
      "Opcional. Sirve para ajustar las explicaciones a su nivel. Puede cambiarlo cuando quiera en Mi cuenta.",
    level: "¿Cuánto sabe de su ámbito?",
    levelNone: "Prefiero no decirlo",
    interests: "¿Qué le interesa?",
    interestsHint: "Por ejemplo: primeros auxilios en el trabajo, liderazgo, Excel.",
  },
  tour: {
    title: "Cómo está organizada Academy",
    learn: {
      title: "Aprender (menú a la izquierda)",
      text: "Mis cursos, sesiones en directo, el compañero de aprendizaje con IA, mentoría y grupos.",
      textNoCompanion: "Mis cursos, sesiones en directo, mentoría y grupos.",
    },
    teach: {
      title: "Enseñar",
      text: "Los cursos que crea y edita, el Estudio, las clases y el seguimiento del progreso de sus estudiantes.",
    },
    studio: {
      title: "Estudio",
      text: "Grabe la pantalla o la cámara, cree presentaciones y vídeos con avatar de IA, y traduzca textos y documentos.",
    },
    manage: {
      title: "Gestionar",
      text: "Personas y roles, su organización, ventas y pagos, integraciones y seguridad.",
      textInternal: "Personas y roles, su organización, integraciones y seguridad.",
    },
    search: {
      title: "Búsqueda (arriba)",
      text: "Encuentra cursos, lecciones y lo dicho en los vídeos. Ctrl+K le lleva allí desde cualquier sitio.",
    },
    account: {
      title: "Su foto (arriba a la derecha)",
      text: "Perfil, acceso y seguridad, asistentes de IA, sus datos, el idioma y cerrar sesión.",
    },
    help: {
      title: "Ayuda (al final del menú)",
      text: "Guías paso a paso para cada página, con imágenes, y de nuevo esta introducción.",
    },
  },
  goals: {
    "start-course": {
      title: "Empezar mi curso",
      text: "Sus cursos, donde los dejó.",
      go: "Ir a mis cursos",
    },
    "ask-ai": {
      title: "Preguntar al compañero de aprendizaje con IA",
      text: "Preguntas sobre su curso, a cualquier hora.",
      go: "Preguntar al compañero de aprendizaje",
    },
    live: {
      title: "Unirse a una sesión en directo",
      text: "Sesiones programadas con sus formadores.",
      go: "Ver sesiones en directo",
    },
    mentoring: {
      title: "Encontrar un mentor",
      text: "Reserve tiempo con alguien con experiencia.",
      go: "Encontrar un mentor",
    },
    groups: {
      title: "Aprender con otros",
      text: "Grupos con notas y conversaciones compartidas.",
      go: "Ir a los grupos",
    },
    "create-course": {
      title: "Crear un curso",
      text: "Módulos, lecciones, cuestionarios y vídeos.",
      go: "Crear un curso",
    },
    record: {
      title: "Grabar un vídeo",
      text: "Pantalla, cámara o ambas, en el navegador.",
      go: "Abrir la grabadora",
    },
    presentation: {
      title: "Crear una presentación",
      text: "Diapositivas en un lienzo, o suba un PDF o PowerPoint.",
      go: "Abrir presentaciones",
    },
    class: {
      title: "Crear una clase",
      text: "Agrupe estudiantes y asigne cursos con plazos.",
      go: "Ir a las clases",
    },
    invite: {
      title: "Invitar a mi equipo",
      text: "Añada formadores y estudiantes, uno a uno o desde una lista.",
      go: "Invitar personas",
    },
    organisation: {
      title: "Configurar mi organización",
      text: "Nombre, dirección del catálogo y su imagen.",
      go: "Abrir los ajustes de la organización",
    },
    sell: {
      title: "Vender cursos en línea",
      text: "Conecte Stripe, fije precios y publique un catálogo.",
      go: "Configurar ventas",
    },
    integrations: {
      title: "Conectar servicios",
      text: "DeepL, HeyGen, Synthesia, LiveAvatar, plataformas de aprendizaje.",
      go: "Abrir integraciones",
    },
  },
} satisfies Widen<typeof en>;
