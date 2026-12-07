// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/catalog";
import type { Widen } from "../../types";

export default {
  signIn: "Iniciar sesión",
  myCourses: "Ir a mis cursos",
  headline: "Aprenda algo nuevo con {organisation}",
  intro: "Cursos en línea para hacer a su ritmo. Elija uno y empiece hoy mismo.",
  coursesHeading: "Nuestros cursos",
  browse: "Ver los cursos",
  courseCount: "{count, plural, one {# curso} other {# cursos}}",
  empty: "Todavía no hay cursos disponibles. Vuelva pronto.",
  loading: "Cargando…",
  notFound: "No encontramos esta página. Puede que el enlace esté desactualizado.",
  loadFailed: "No se pudo cargar esta página.",
  tryAgain: "Intentar de nuevo",
  backHome: "Ir a la página de inicio",
  free: "Gratis",
  lessons: "{count, plural, one {# lección} other {# lecciones}}",
  minutes: "{count} min",
  hours: "{count, plural, one {# hora} other {# horas}}",
  hoursMinutes: "{hours} h {minutes} min",
  viewCourse: "Ver curso",
  pageTitle: "Cursos de {organisation}",
  footer: "Cursos en línea de {organisation}",
  platform: {
    headline: "Cursos y seminarios de proveedores de formación",
    intro:
      "Aprenda en línea a su ritmo, con organizaciones que dominan su materia. Encuentre un curso o conozca a los proveedores.",
    findProvider: "Buscar un proveedor",
    providerCount: "{count, plural, one {# proveedor} other {# proveedores}}",
    coursesHeading: "Cursos",
    providersHeading: "Proveedores de formación",
    searchCourses: "Buscar cursos",
    searchProviders: "Buscar proveedores",
    noCourseMatch: "Ningún curso coincide con su búsqueda.",
    noProviderMatch: "Ningún proveedor coincide con su búsqueda.",
    noProviders: "Ningún proveedor ha publicado todavía su página.",
    shown: "{shown} de {total}",
    more: "Mostrar más",
    visit: "Ver proveedor",
    ranking: "Cómo se ordenan aquí los cursos y los proveedores",
    rankingTitle: "Clasificación en el catálogo",
  },
  rankingPage: {
    intro:
      "Estos son los principales parámetros que determinan el orden de los cursos y los proveedores en el catálogo:",
    courses:
      "La lista de cursos muestra los cursos publicados de todos los proveedores que coinciden con las palabras de búsqueda en el título, el resumen o el nombre del proveedor. El curso publicado más recientemente aparece en primer lugar.",
    providers:
      "La lista de proveedores muestra los proveedores publicados que coinciden con las palabras de búsqueda en su nombre o eslogan, en orden alfabético.",
    home: "Si la página de inicio muestra el catálogo de un proveedor y la plataforma no ha establecido ninguno, se muestra el proveedor con más cursos públicos.",
    providerPage:
      "En la página de un proveedor, sus cursos se ordenan de más reciente a más antiguo; sus formadores, en el orden que indique el proveedor; y sus sesiones públicas en directo, por fecha de inicio (en el caso de una serie que se imparte una sola vez, por la fecha de la próxima sesión).",
    ratings: "Las valoraciones se muestran junto a cada curso, pero no modifican el orden.",
    paid: "Ningún proveedor puede pagar para obtener una posición mejor. Las ofertas propias de la plataforma no se muestran por delante de los cursos de los proveedores.",
    binding:
      "El texto vinculante es el Anexo F de las Condiciones para Organizaciones, en inglés. Los cambios se comunican a los proveedores con al menos 15 días de antelación.",
    terms: "Consulta las Condiciones para organizaciones.",
  },
  about: {
    heading: "Sobre {organisation}",
    contact: "Contacto",
    website: "Sitio web",
    email: "Correo",
    phone: "Teléfono",
  },
  checkout: {
    open: "Reservar",
    title: "Su reserva",
    summary: "Lo que reserva",
    total: "Precio total: {price}",
    totalWithVoucher: "Precio total con su vale: {price}",
  },
  legal: {
    heading: "Aviso legal",
    title: "Textos legales de {organisation}",
    intro:
      "Estos textos son propiedad de {organisation}. Para el uso de la propia Academy, se aplican sus condiciones de uso y su política de privacidad.",
    none: "{organisation} aún no ha publicado ningún texto legal aquí.",
    opensExternal: "Abre la página de {organisation}",
    opensTermly: "Abre el texto de {organisation} en Termly",
    opensOwn: "Abre el texto de {organisation}",
    onWebsite: "{organisation} en el sitio web",
    updated: "Última modificación {date}",
    open: "Abrir {document}",
    back: "Volver a {organisation}",
    seller: "Vendedor: {organisation}",
    sellerPlatform: "Vendido por Academy en nombre de {organisation}",
    trader:
      "{organisation} vende como empresa, por lo que se aplican sus derechos como consumidor, incluido el derecho de desistimiento cuando la ley lo prevea. {organisation} es responsable del curso y de dichos derechos; la Academy gestiona la plataforma.",
    traderPlatform:
      "Academy vende como empresa, por lo que se aplican sus derechos como consumidor, incluido el derecho de desistimiento cuando la ley lo prevea. Academy se hace responsable de ellos; {organisation} imparte el curso.",
    traderSession:
      "{organisation} vende como empresa, por lo que se aplican sus derechos como consumidor, incluido el derecho de desistimiento cuando la ley lo prevea. {organisation} es responsable de la sesión y de dichos derechos; la Academy gestiona la plataforma.",
    traderSessionPlatform:
      "Academy vende como empresa, por lo que se aplican sus derechos como consumidor, incluido el derecho de desistimiento cuando la ley lo prevea. Academy se hace responsable de ellos; {organisation} imparte la sesión.",
    requirements:
      "Lo que necesita: un navegador web actualizado y una conexión a Internet. El curso también funciona en el móvil.",
    contract: "Su contrato para este curso es con {organisation}. Se aplican sus condiciones:",
    contractPlatform:
      "Su contrato para este curso es con Academy; se aplican sus condiciones de venta y la información sobre desistimiento. {organisation} imparte el curso.",
    requirementsSession:
      "Lo que necesita: un navegador web actualizado y una conexión a Internet. La sesión también funciona en el móvil.",
    contractSession: "Su contrato para esta sesión es con {organisation}. Se aplican sus condiciones:",
    contractSessionPlatform:
      "Su contrato para esta sesión es con Academy; se aplican sus condiciones de venta y la información sobre desistimiento. {organisation} imparte la sesión.",
    joining: "Al inscribirse en {organisation}: su política de privacidad explica cómo se gestionan sus datos.",
    platformTexts: "Al usar la Academy se aplican sus condiciones de uso y política de privacidad.",
  },
  waiver: {
    content:
      "Solicito que el acceso comience de inmediato, antes de que finalice el plazo de desistimiento de 14 días. Reconozco que perderé mi derecho de desistimiento tan pronto como comience el acceso.",
    service:
      "Solicito que el servicio comience antes de que finalice el plazo de desistimiento de 14 días. En caso de desistimiento, pagaré por lo prestado hasta ese momento; una vez que se haya prestado en su totalidad, mi derecho de desistimiento quedará extinguido.",
    consent:
      "Consiento expresamente que {seller} comience el suministro de los contenidos digitales del curso adquiridos antes de que finalice el plazo de desistimiento de 14 días.",
    acknowledge:
      "Reconozco que perderé mi derecho de desistimiento en cuanto comience el suministro de los contenidos digitales.",
  },
  trainers: {
    heading: "Nuestros formadores",
    at: "Formador en {organisation}",
    courses: "Cursos de {name}",
    noCourses: "Todavía no hay cursos públicos.",
  },
  course: {
    back: "Todos los cursos",
    whatsInside: "Qué incluye",
    outlineEmpty: "Las lecciones de este curso se están preparando.",
    price: "Precio",
    oneTime: "Pago único",
    freeNote: "Inscripción gratuita. Solo necesita una cuenta.",
    securePayment: "El pago se procesa de forma segura con Stripe.",
  },
  register: {
    subtitle: "La usará para iniciar sesión y seguir su progreso.",
    name: "Su nombre",
    submitPaid: "Registrarse y pagar {price}",
    haveAccount: "¿Ya tiene una cuenta?",
    signIn: "Iniciar sesión",
    exists: "Ya tiene una cuenta con este correo electrónico. Inicie sesión para continuar.",
  },
  access: {
    joinWithAccount:
      "Ha iniciado sesión. Continúe como estudiante en {organisation} con su cuenta: la organización ve su nombre, su correo y su progreso en los cursos de la organización, nada más.",
    joinButton: "Continuar en {organisation}",
    youHaveIt: "Ya tiene este curso.",
    open: "Abrir curso",
    join: "Unirse gratis",
    joining: "Uniéndose…",
    buy: "Comprar por {price}",
    vatIncluded: "Precio total, IVA incluido.",
    vatByCountry: "Precio total, IVA incluido. El tipo impositivo depende de su país.",
    vatNone: "Precio total. El vendedor no aplica IVA.",
    redirecting: "Le llevamos a la página de pago…",
    paymentsUnavailable:
      "El pago en línea aún no está disponible. Póngase en contacto con {organisation} para obtener este curso.",
    welcomeTitle: "¡Ya está dentro!",
    welcomeText: "Su curso está listo. ¡Disfrute aprendiendo!",
    start: "Empezar el curso",
    confirming: "Confirmando su pago…",
    confirmingHint: "Suele tardar solo unos segundos. Mantenga esta página abierta.",
    processingTitle: "Su pago se está procesando",
    processingText:
      "Algunos métodos de pago tardan más, a veces unos días. Tendrá acceso automáticamente en cuanto llegue el pago.",
    goHome: "Ir a mi página de inicio",
    cancelled: "El pago se canceló y no se le ha cobrado nada. Puede intentarlo de nuevo cuando quiera.",
    paidSignIn: "¡Gracias por su pago! Inicie sesión para abrir su curso.",
  },
  events: {
    heading: "Próximas sesiones en directo",
    meta: "{minutes} min · con {host}",
    seatsLeft: "{count, plural, one {Queda # plaza} other {Quedan # plazas}}",
    full: "Completo",
    notFound: "Esta sesión no existe (o ya no está disponible) o el enlace de invitación ya no es válido.",
    kicker: "Sesión en directo",
    about: "De qué trata",
    noDescription: "Aún no hay descripción.",
    when: "Cuándo",
    duration: "Duración",
    minutes: "{count, plural, one {# minuto} other {# minutos}}",
    host: "Dirigida por",
    course: "Curso",
    places: "Plazas",
    privacy:
      "Participa desde el navegador, sin instalar nada. La imagen y el sonido pasan por el servidor multimedia propio de la organización; usted decide si enciende la cámara.",
    ended: "Esta sesión ha terminado.",
    registered: "Inscripción realizada. Le hemos enviado por correo los detalles y una entrada de calendario.",
    joinNow: "Unirse ahora",
    openRoom: "Ir a la sala de espera",
    cancel: "Cancelar la inscripción",
    register: "Inscribirse",
    registerTitle: "Inscribirse",
    registerSubtitle: "Cree su cuenta: con ella participará en la sesión y podrá volver a encontrarla más tarde.",
    book: "Reservar con obligación de pago ({price})",
    registerSubmitPaid: "Crear cuenta y pagar {price}",
    paymentsUnavailable:
      "El pago en línea aún no está disponible. Póngase en contacto con {organisation} para reservar esta sesión.",
    replay: "Grabación",
    replaySignIn: "Inicie sesión para ver la grabación",
    recorded: "Esta sesión se graba.",
    seriesDates: "{count, plural, one {La # fecha} other {Las # fechas}}",
    seriesOneRegistration: "Una inscripción vale para todas las fechas.",
    cancelled: "Esta sesión se ha cancelado.",
  },
  consent: {
    notice:
      "Con la reserva, {organisation} recibe su nombre, su correo y su progreso en lo que reserva; nada de otras organizaciones.",
  },
  shared: {
    title: {
      course: "Qué obtiene {organisation} por este curso",
      event: "Qué obtiene {organisation} por esta sesión en directo",
      class: "Qué obtiene {organisation} por esta clase",
    },
    items: {
      identity: "Su nombre y correo electrónico, la fecha de inscripción y la de su última conexión",
      bookings: "Reservas y pagos",
      progress: "Tu progreso en las lecciones",
      quizzes:
        "Sus respuestas y resultados en los cuestionarios, así como las estimaciones de competencias derivadas de ellos",
      submissions: "Tus entregas, con sus notas y comentarios",
      labs: "Tu código y las ejecuciones en los ejercicios de programación",
      modules:
        "Información que proporcionan los paquetes del curso y los contenidos externos, como puntuaciones y finalización",
      policies: "Que haya confirmado sus políticas",
      live: "Su inscripción y asistencia a las sesiones en directo, sus mensajes de chat y, si tiene activados los subtítulos, lo que diga",
      class:
        "En la clase: los formadores y el resto de alumnos ven tu nombre y tu foto; los formadores también ven tus entregas",
      mentoring:
        "Si tienes mentor: tareas, hitos y título de tu espacio de mentoría, además de los temas de tus citas (mensajes, archivos y notas son confidenciales entre tú y tu mentor).",
      certificate: "Tu certificado al finalizar",
      rating: "Las valoraciones o comentarios que escribas",
      forwarding:
        "{organisation} transmite las inscripciones, las finalizaciones y los certificados a sus propios sistemas",
    },
    notShared:
      "No se comparte: tus conversaciones con el asistente de aprendizaje con IA, la información que le proporcionas sobre ti mismo y la frecuencia con la que lo usas, tus datos de inicio de sesión, tus notas y mensajes privados, ni tu aprendizaje con otras organizaciones.",
  },
} satisfies Widen<typeof en>;
