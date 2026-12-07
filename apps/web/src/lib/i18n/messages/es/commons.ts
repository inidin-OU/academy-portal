// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/commons";
import type { Widen } from "../../types";

export default {
  media: {
    illustrate: "Añadir imágenes",
    working: "En curso …",
    narrateProgress: "{n, plural, one {# diapositiva locutada …} other {# diapositivas locutadas …}}",
    narrateDone:
      "{n, plural, =0 {No queda nada por locutar.} one {# diapositiva locutada.} other {# diapositivas locutadas.}}",
    illustrateProgress: "{n, plural, one {# imagen añadida …} other {# imágenes añadidas …}}",
    illustrateDone:
      "{n, plural, =0 {Ninguna imagen nueva: cada diapositiva de título ya tiene una o no se encontró nada libre.} one {# imagen añadida, con su atribución.} other {# imágenes añadidas, con sus atribuciones.}}",
    videosStarted:
      "{n, plural, =0 {Ninguna lección tiene notas del orador para un vídeo.} one {# vídeo iniciado; aparece en la biblioteca de Estudio.} other {# vídeos iniciados; aparecen en la biblioteca de Estudio.}}",
    provider: "Proveedor de vídeo",
    avatar: "Avatar",
  },
  runStatus: {
    queued: "En cola",
    waiting: "Esperando aprobación",
    running: "En curso",
    done: "Terminada",
    failed: "Fallida",
    cancelled: "Cancelada",
  },
  owned: {
    features: {
      title: "Funciones",
      hint: "Lectura en voz alta, versión en audio y más: añádelas con puntos o dinero",
      transcript: "La transcripción de todo lo hablado viene con cada función sin coste. Las voces son voces de IA.",
      none: "Todavía no tienes puntos y ahora mismo no se puede pagar aquí. Con un vale de puntos puedes añadir funciones igualmente: introduce su código abajo.",
      payMoney: "Pagar con dinero en su lugar",
      payMoneyPro: "Pagar con dinero en su lugar ({percent} % de descuento Pro)",
      orderMoney: "Añadir por {price}",
      orderPoints: "Añadir por {points} puntos",
      short: "No hay puntos suficientes.",
      voucher: "Canjear vale de puntos",
      voucherPlaceholder: "Código del vale",
      voucherDone: "{points} puntos añadidos.",
      ordered: "Añadido. El audio se está creando; lo verás aquí cuando esté listo.",
      failed: "No se pudo crear; te hemos devuelto los puntos o el dinero.",
      status: {
        pending: "pendiente de pago",
        ordered: "en creación",
        ready: "listo",
        failed: "devuelto",
        returned: "retirado",
      },
    },
    title: "Mis cursos a petición",
    hint: "Cursos creados para usted. Son suyos: para aprender y descargar, también cuando termine Pro.",
    downloads: "Descargar",
    ai: "Creado por IA",
    revised: "actualizado el {date}",
    meta: "{lessons, plural, one {# lección} other {# lecciones}} · creado el {date}",
    organisation: "De su organización",
    shared: "Compartido con los formadores",
    share: "Compartir con los formadores",
    shareHint: "Los formadores podrán usarlo también para otras personas; sigue en sus cursos.",
    noDownloads: "Su organización no permite descargar este curso.",
    preparing: "Preparando …",
    formats: {
      script_pdf: "Guion (PDF)",
      slides_pdf: "Diapositivas (PDF)",
      quizzes_pdf: "Preguntas (PDF)",
      solutions_pdf: "Preguntas con soluciones (PDF)",
      cards_tsv: "Tarjetas (Anki)",
      archive_zip: "Todo en Markdown (ZIP)",
      cmi5_zip: "Paquete cmi5",
    },
  },
  org: {
    order: {
      title: "Solicitar un curso",
      hint: "La fábrica de cursos de su organización crea un curso para usted, primero a partir de su propio material, y se lo entrega cuando está listo.",
      topic: "Tema",
      topicPlaceholder: "p. ej. Teletrabajo según nuestras normas",
      language: "Idioma",
      submit: "Solicitar curso",
      orders: "Tus solicitudes",
      steps: {
        design: "Diseñando el tema",
        blocks: "Redactando y comprobando los bloques",
        compose: "Montando el curso",
      },
      failed: "No se pudo crear este curso. No se le ha cobrado nada.",
    },
    runs: {
      cancel: "Cancelar",
      open: "Abrir curso",
    },
    settings: {
      title: "Cursos a petición",
      hint: "Su personal puede solicitar un curso para sí. Se crea con la IA de su organización, primero a partir de sus documentos; lo que se encuentra queda en su organización.",
      requests: "El personal puede solicitar cursos",
      requestsHint: "Los solicitan en Mis cursos.",
      costCap: "Presupuesto por curso (€)",
      hardCap: "Límite estricto por curso (€)",
      capsHint:
        "Hasta el presupuesto, un curso se crea sin preguntar; hasta el límite estricto, continúa y queda marcado; después, espera su aprobación más abajo.",
      downloads: "Se pueden descargar los cursos",
      downloadsHint: "Guion, diapositivas, preguntas, tarjetas y cmi5. Los formadores pueden cambiarlo por curso.",
      limit: "Límite por persona y mes",
      limitHint:
        "Cuántos cursos puede solicitar una persona al mes, mediante el compañero o directamente. Los fallidos y cancelados no cuentan.",
      perMonth: "Cursos por persona y mes",
      save: "Guardar",
      saved: "Guardado.",
    },
    studio: {
      title: "Estudio de cursos",
      intro:
        "La fábrica de cursos de su organización: encargue un curso para sus equipos o construya un tema paso a paso. Los cursos llegan como borradores en Cursos, para que los revise y publique.",
      form: {
        title: "Nuevo curso",
        hint: "La fábrica toma el tema adecuado de su organización o crea uno, redacta y comprueba lo que falta con la IA de su organización, dentro de sus límites por curso, y deja un borrador de curso.",
        goal: "Objetivo",
        start: "Iniciar",
      },
      tabs: {
        topics: "Temas",
        orders: "Pedidos de cursos",
        ordersRunning: "Pedidos de cursos ({count} en curso)",
      },
      noOrders: "Aún no se ha solicitado ningún curso.",
    },
    downloads: {
      title: "Descargas",
      hint: "Si las personas para las que se creó este curso pueden descargarlo.",
      org: "Según lo configure la organización ({state})",
      stateOn: "permitido",
      stateOff: "no permitido",
      on: "Permitido",
      off: "No permitido",
    },
  },
  runs: {
    course: {
      courseTitle: "Título del curso",
      level: "Nivel",
      levels: {
        beginner: "Inicial",
        intermediate: "Intermedio",
        advanced: "Experto",
      },
      size: "Extensión",
      sizes: {
        short: "Corto – unos 2 módulos de 2 lecciones",
        medium: "Medio – unos 4 módulos de 3 lecciones",
        long: "Largo – unos 6 módulos de 4 lecciones",
      },
    },
  },
} satisfies Widen<typeof en>;
