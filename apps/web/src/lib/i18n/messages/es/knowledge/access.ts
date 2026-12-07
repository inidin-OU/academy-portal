// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../../en/knowledge/access";
import type { Widen } from "../../../types";

export default {
  conflicts: {
    title: "Contradicciones",
    intro:
      "Estos documentos sobre el mismo tema dicen cosas distintas. Corríjalos en su fuente y marque después la contradicción como resuelta: el personal se forma con lo que dicen.",
    version: "Versión {version}",
    changed: "Modificado el {date}",
    resolved: "Resuelta",
    dismissed: "No es una contradicción",
  },
  courseSources: {
    notice:
      "Redactado por IA a partir de los documentos de su organización. Revise cada lección con sus fuentes y corríjala antes de publicar el curso.",
    label: "Fuentes:",
    changed: "modificado desde entonces",
    gone: "ya no está en el conocimiento",
  },
  freshness: {
    summary:
      "{count, plural, one {# lección se basa} other {# lecciones se basan}} en fuentes que han cambiado desde que se redactaron. Haga que se redacten de nuevo, o actualícelas usted mismo y confirme que están al día.",
    badge: "{count, plural, one {Fuentes cambiadas (# lección)} other {Fuentes cambiadas (# lecciones)}}",
    changed: "Fuente cambiada desde entonces:",
    gone: "Fuente ya no disponible:",
    revise: "Redactar de nuevo a partir de las fuentes",
    revising: "La lección se está redactando de nuevo a partir de las fuentes actuales…",
    ready: "Hay un borrador revisado. Revíselo antes de aplicarlo.",
    showDraft: "Mostrar borrador",
    hideDraft: "Ocultar borrador",
    apply: "Aplicar",
    dismiss: "Descartar",
    failed: "La revisión ha fallado: {error}",
    confirm: "Actualizada por mí – confirmar que está al día",
    confirmHint: "Toma las fuentes tal como están ahora; el aviso se cierra.",
  },
  access: {
    intro:
      "Quién puede leer un documento viene de su fuente: grupos, personas, todos y etiquetas. Aquí decide qué etiquetas restringen la lectura, qué equipos representan grupos que el portal no puede asignar por sí mismo y qué pueden ver los formadores además de sus propios permisos. La búsqueda, el compañero de aprendizaje con IA y los borradores de cursos solo usan lo que una persona puede ver.",
    groupsTitle: "Grupos de las fuentes",
    groupsIntro:
      "Los grupos de Microsoft Entra y de Google se asignan a las personas automáticamente. Para los demás (grupos de Confluence, grupos de sitio de SharePoint, grupos de Windows sin Entra), elija los equipos cuyos miembros pertenecen a ellos.",
    noGroups: "Aún no hay grupos: aparecen en cuanto los conectores informan de permisos.",
    labelsTitle: "Etiquetas",
    labelsIntro:
      "Etiquetas en los documentos, como las etiquetas de confidencialidad. Una etiqueta que restringe la lectura solo deja leer sus documentos a las personas de los equipos elegidos, además de los permisos de la fuente.",
    noLabels: "Aún no hay etiquetas.",
    restricts: "Restringe la lectura",
    restrictsShort: "restrictiva",
    groupTeams: "Miembros de:",
    noTeams: "Aún no hay equipos: créelos en Equipos (o sincronícelos con su directorio).",
    clearedTeams: "Autorizado para:",
    addTeam: "Añadir equipo…",
    refresh: "Volver a leer los grupos de todos",
    refreshed:
      "{count, plural, one {# persona se vuelve} other {# personas se vuelven}} a leer en los próximos minutos.",
    trainersTitle: "Formadores",
    trainersIntro:
      "Los formadores ven lo que permiten sus propios permisos. Deles todo el conocimiento, o los grupos y etiquetas de las áreas para las que crean formaciones.",
    noTrainers: "No hay formadores.",
    allKnowledge: "Todo el conocimiento",
    areas: "Áreas:",
    addArea: "Añadir grupo o etiqueta…",
    checkTitle: "¿Qué ve una persona?",
    resolve: "Volver a leer los grupos",
    sees: "Lee {documents} de {total} documentos; como formador {asTrainer}.",
    resolvedAt: "Grupos leídos: {time}.",
    notResolved: "Grupos aún no leídos.",
    everyone: "Todos",
    via: {
      email: "dirección",
      directory: "directorio",
      team: "equipo",
      mapping: "asignado",
    },
    systems: {
      entra: "Entra",
      ad: "Windows",
      google: "Google",
      sharepoint: "SharePoint",
      confluence: "Confluence",
      purview: "Purview",
      email: "Correo",
      domain: "Dominio",
      org: "Organización",
      drive_label: "Etiqueta de Drive",
    },
  },
  audience: {
    title: "Quién puede hacer este curso",
    previewTitle: "Quién podría hacerlo",
    openToAll: "Todos en la organización pueden leer sus fuentes.",
    restricted:
      "{people} de {total} personas pueden leer todas sus fuentes. Solo a ellas se les puede asignar el curso.",
    labels: "etiqueta {names}",
    classes: "clases {names}",
  },
  live: {
    title: "Buscar en directo en las fuentes",
    intro:
      "Busca lo que contienen ahora las fuentes, a través de sus conectores (con el acceso propio de estos, por eso solo aquí), y muestra si Academy ya tiene cada elemento.",
    placeholder: "Palabras para buscar en las fuentes…",
    search: "Buscar en directo",
    searching: "Buscando en las fuentes…",
    none: "No se encontró nada en esta fuente.",
    noSources: "Ninguna de sus fuentes puede buscar en directo.",
    notHeld: "Aún no está en Academy",
    sync: "Sincronizar ahora",
    syncRequested: "Sincronización solicitada",
    errors: {
      connector_offline: "El conector está desconectado.",
      connector_timeout: "El conector no respondió a tiempo.",
      source_denied: "La fuente rechazó la búsqueda.",
      not_supported: "Este conector no puede buscar en directo.",
      other: "La búsqueda falló en esta fuente.",
      detail: "Detalles: {detail}",
    },
  },
  privacy: {
    process: {
      title: "Cómo se revisa un documento",
      meta: "Siete pasos, iguales para cada documento",
      read: {
        title: "Lectura",
        text: "Se lee el archivo y su texto queda sellado en la zona de revisión. Todavía nada lo busca y ningún modelo lo lee.",
      },
      filter: {
        title: "Primera limpieza",
        text: "Patrones fijos y el detector de nombres del servidor de la plataforma eliminan nombres, direcciones de correo, números de teléfono y similares. Solo entonces el análisis lee el inicio y clasifica el documento.",
      },
      review: {
        title: "Su modelo de revisión",
        text: "Si lo ha configurado, su propio modelo vuelve a leer el documento y encuentra lo que el filtro pasó por alto; en un documento sobre personas separa etiquetas de valores. En el modo de protección es obligatorio.",
        textManaged:
          "Su modelo de revisión, el suyo propio o el que la plataforma aloja para usted, vuelve a leer el documento y encuentra lo que el filtro pasó por alto; en un documento sobre personas separa etiquetas de valores. En el modo de protección es obligatorio.",
      },
      understand: {
        title: "Comprensión",
        text: "El modelo de su organización solo recibe texto limpio, o de un documento sobre personas solo su esqueleto, y explica contenido y estructura.",
      },
      check: {
        title: "Comprobación antes de guardar",
        text: "Si un valor del original aparece en el resultado (un número, una fecha, un nombre, unas iniciales), nada se guarda como listo: el documento espera en Revisar.",
      },
      state: {
        title: "Estado",
        text: "Listo: se usa. Revisar: una persona lo aprueba, lo hace leer de nuevo o lo omite. Omitido: no se usa, con el motivo.",
      },
      tidy: {
        title: "Limpieza",
        text: "El texto en bruto de la zona de revisión se elimina en cuanto el documento está terminado, a más tardar a los siete días.",
      },
    },
    review: {
      title: "Su modelo de revisión",
      meta: "Un modelo en un servidor propio (opcional, obligatorio en el modo de protección)",
      metaManaged:
        "Un modelo en un servidor propio o alojado para usted por la plataforma (opcional, obligatorio en el modo de protección)",
      optional:
        "Opcional: un modelo en un servidor propio (vLLM, Ollama o llama.cpp) lee cada documento antes que nada, encuentra personas que el filtro pasó por alto y entiende estructuras que la plataforma no reconoce. Basta un modelo pequeño de 2 a 3 mil millones de parámetros en una CPU.",
      required:
        "El modo de protección está activado: los documentos solo se leen a través de su modelo de revisión. Sin él, esperan.",
      url: "Dirección del servidor",
      urlHint:
        "Solo https, con clave. Se rechazan las API de proveedores en la nube (OpenAI, Anthropic, Mistral, Azure OpenAI y similares).",
      model: "Modelo",
      modelHint: "Tal como lo lista el servidor, p. ej. qwen3.5:2b.",
      key: "Clave",
      keySet: "Hay una clave: deje el campo vacío para conservarla.",
      declaration:
        "Confirmo que este servidor pertenece a nuestra organización o funciona bajo su control y que no entrega texto de documentos a terceros.",
      save: "Comprobar y guardar",
      check: "Comprobar de nuevo",
      remove: "Quitar",
      seen: "Visto en {address}, certificado {certificate}",
      checked: "comprobado {time}",
      state: {
        ok: "Listo",
        changed: "Cambiado: confirmar de nuevo",
        failed: "No disponible",
      },
      server: {
        vllm: "vLLM",
        ollama: "Ollama",
        llamacpp: "llama.cpp",
      },
      managed: {
        badge: "Alojado por la plataforma",
        state: {
          ok: "Listo",
          changed: "Cambiado: la plataforma lo revisa",
          failed: "No disponible: la plataforma se encarga",
        },
        intro:
          "La plataforma aloja este modelo de revisión para su organización como servicio adicional que usted ha contratado; ese encargo fija sus condiciones. La dirección y la clave quedan en la plataforma; usted ve el modelo que utiliza.",
        use: "Usar el modelo de revisión alojado por la plataforma",
        onHint:
          "Activado: lee sus documentos antes que nada. Sus propios ajustes de abajo quedan bloqueados y se conservan.",
        offHint:
          "Desactivado: lee su propio modelo de revisión de abajo, si ha configurado uno. Puede volver a activar el alojado en cualquier momento.",
        offRequired:
          "El modo de protección está activado: sin modelo de revisión, sus documentos esperan. Configure el suyo abajo o vuelva a activar el alojado.",
        set: "Configurado por la plataforma el {time}",
        switched: "cambiado el {time} por {name}",
        locked:
          "Configurado por la plataforma: estos campos son de solo lectura. Desactive el modelo de revisión alojado para configurar el suyo.",
        hidden: "Configurado por la plataforma",
      },
    },
    protection: {
      title: "Modo de protección",
      intro:
        "Para organizaciones cuyos documentos siempre son sensibles: clínicas, consultas, servicios de atención, bufetes, asesores fiscales y otros titulares de secreto profesional. En el modo de protección los documentos solo se leen a través de su modelo de revisión, y lo que se deriva de expedientes espera la aprobación de una persona. El operador lo activa tras revisar su declaración; la base jurídica sigue siendo de su organización.",
      state: {
        off: "Desactivado",
        requested: "Solicitado: el operador lo revisa",
        on: "Activado",
        declined: "Rechazado",
      },
      requested: "Solicitado {time}",
      responsibility: "Organización y responsabilidad",
      responsibilityHint: "Quién lo solicita, en nombre de quién, su contacto de protección de datos.",
      purposeBasis: "Finalidad y base jurídica",
      purposeBasisHint:
        "Para qué, de quién son los datos, la base según el art. 6 y la excepción según el art. 9 del RGPD, su EIPD.",
      contractFlow: "Contrato y flujo de datos",
      contractFlowHint:
        "Sus encargados del tratamiento, dónde funciona su modelo de revisión, dónde están los datos, cuándo se eliminan.",
      readiness: "Preparación",
      readinessHint: "Su modelo de revisión probado, quién aprueba los documentos, quién puede ver qué.",
      confirm:
        "Confirmo que estos datos son correctos y que nuestra organización sigue siendo responsable de la licitud de su tratamiento.",
      submit: "Solicitar el modo de protección",
    },
  },
} satisfies Widen<typeof en>;
