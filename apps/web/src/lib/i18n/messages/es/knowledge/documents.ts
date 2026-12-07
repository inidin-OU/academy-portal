// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../../en/knowledge/documents";
import type { Widen } from "../../../types";

export default {
  browse: {
    open: "Examinar…",
    title: "Ruta",
    top: "Inicio",
    enter: "Abrir",
    choose: "Elegir",
    chooseHere: "Elegir esta carpeta",
    empty: "No hay carpetas aquí.",
  },
  documents: {
    intro:
      "Lo que el análisis encontró en cada documento. Solo se conservan los pasajes, el resumen y las categorías; el original permanece en su fuente.",
    empty: "Todavía no hay documentos.",
    source: "Fuente",
    allSources: "Todas las fuentes",
    statusLabel: "Estado",
    allStatuses: "Todos los estados",
    allTopics: "Todos los temas",
    allTypes: "Todos los tipos",
    search: "Buscar en los títulos",
    title: "Documento",
    type: "Tipo",
    topics: "Temas",
    page: "Página {page} de {pages}",
    total: "{count, plural, one {# documento} other {# documentos}}",
    status: {
      awaiting_content: "Esperando contenido",
      pending: "Esperando análisis",
      processing: "Leyéndose",
      quarantined: "Pendiente de aprobación",
      ready: "Listo",
      review: "Por revisar",
      excluded: "Excluido",
      skipped: "Omitido",
      failed: "Fallido",
    },
    analysing: "En análisis",
    queued: "En la cola para su análisis.",
    stage: {
      analysing: "Análisis: lee el comienzo y lo clasifica.",
      people: "Elimina las personas que nombra.",
      structure: "Describe su estructura, sin las personas que contiene.",
    },
    now: {
      awaiting_content: "Espera su contenido: la próxima sincronización de la fuente lo trae.",
      pending: "En la cola para su análisis.",
      processing: "Se está leyendo ahora.",
      quarantined: "Espera a que un administrador apruebe el archivo.",
      ready: "Listo: la búsqueda, los cursos y el bot de conocimiento lo usan.",
      readySearchOnly:
        "Listo: solo la búsqueda y el bot de conocimiento lo usan. Un resultado muestra el pasaje con los nombres, leído en directo de la fuente, a quienes pueden leer allí el original.",
      review: "Te espera: publícalo o exclúyelo.",
      excluded: "Excluido: la búsqueda, los cursos y el bot no lo usan.",
      skipped: "No incorporado.",
      failed: "Fallido.",
    },
    why: {
      confidential:
        "El análisis lo consideró confidencial (contratos, finanzas, detalles de seguridad y similares): publícalo para el público de su fuente o exclúyelo.",
      restricted:
        "Tiene en su fuente permisos propios que el conector no puede comunicar: publícalo para el público de su fuente o exclúyelo.",
    },
    showDetails: "Mostrar detalles",
    hideDetails: "Ocultar detalles",
    handling: {
      title: "Tratamiento",
      intro:
        "Cómo trata el portal este documento a partir de ahora. Salvo con «Omitir en adelante», un cambio hace que se analice de nuevo.",
      auto: "Automático",
      autoHint:
        "Deciden las reglas: un documento sobre personas se excluye, uno que nombra personas las pierde, las categorías especiales se eliminan enteras.",
      skip: "Omitir en adelante",
      skipHint:
        "Excluido y no analizado de nuevo, aunque cambie en su fuente. Se marca solo cuando las reglas excluyen un documento.",
      force: "Procesar de todos modos",
      forceHint:
        "Nunca se excluye por sus personas: se eliminan de cada pasaje (nombres, direcciones de correo, teléfonos …), los pasajes sobre salud, creencias y similares se siguen eliminando enteros, y el documento da un resultado.",
      search_only: "Solo búsqueda",
      search_onlyHint:
        "Se procesa como con «Procesar de todos modos», pero solo lo usan la búsqueda y el bot de conocimiento, nunca los cursos ni el mentor. Un resultado muestra el pasaje con los nombres reales, leído en directo de la fuente, a quienes pueden leer allí el original.",
      byRules: "Marcado solo: las reglas excluyeron este documento. Elige otro tratamiento para que se lea de nuevo.",
      skipNote:
        "Se omite a partir de ahora, aunque cambie en su fuente. Elige otra opción en Tratamiento para que se lea de nuevo.",
      skipConfirm:
        "¿Omitir este documento en adelante? Se eliminan sus pasajes y no se analiza de nuevo hasta que elijas otra cosa.",
      searchOnlyConfirm:
        "Solo búsqueda: quienes pueden leer el original en su fuente ven sus pasajes con los nombres reales en la búsqueda y en el bot de conocimiento. Tu organización decide que esto es correcto para este documento. ¿Continuar?",
    },
    peopleRemoved: "Datos personales eliminados: {kinds}. El contenido temático se mantiene.",
    oldRule:
      "Se excluyó según la norma anterior, que eliminaba todos los documentos que mencionaban a una persona. Vuelva a procesarlo para aplicar la norma actual: «Analizar de nuevo» el documento de un conector, o súbalo de nuevo.",
    removedKind: {
      names: "{count, plural, one {# nombre} other {# nombres}}",
      cells: "{count, plural, one {# celda de tabla} other {# celdas de tabla}}",
      emails: "{count, plural, one {# dirección de correo} other {# direcciones de correo}}",
      phones: "{count, plural, one {# número de teléfono} other {# números de teléfono}}",
      ibans: "{count, plural, one {# IBAN} other {# IBAN}}",
      logins: "{count, plural, one {# nombre de usuario} other {# nombres de usuario}}",
      special:
        "{count, plural, one {# pasaje sobre salud, creencias o similar} other {# pasajes sobre salud, creencias o similar}}",
    },
    cutPassages:
      "No se incorporaron {count, plural, one {# pasaje} other {# pasajes}} por encima del límite por documento.",
    cut: {
      limit_storage:
        "{count, plural, other {Leído parcialmente: no se conservaron # pasajes que superaban la capacidad de almacenamiento de la organización. Un complemento de almacenamiento libera espacio.} one {Leído parcialmente: no se conservaron # pasajes más allá del almacenamiento de la organización. Un complemento de almacenamiento libera espacio.}}",
      limit_rows:
        "{count, plural, other {Leído parcialmente: no se conservaron # filas más allá del número de filas por hoja que lee la plataforma.} one {Leído parcialmente: #a fila más allá del número de filas por hoja que lee la plataforma no se conservó.}}",
      limit_pages:
        "{count, plural, other {Leído parcialmente: no se conservaron # pasajes más allá de las páginas por archivo que lee la plataforma.} one {Leído parcialmente: no se conservó # pasaje más allá de las páginas por archivo que lee la plataforma.}}",
    },
    partial: "Leído parcialmente",
    copyProtected: "Protegido contra copia",
    copyProtectedHint:
      "Un PDF que restringe la copia, leído después de que su organización confirmara sus derechos sobre el contenido.",
    copyProtectedConfirm: "Confirmar los derechos y leer",
    copyProtectedQuestion:
      "¿Tiene su organización derecho a usar el contenido de «{title}» para su conocimiento, aunque el PDF restrinja la copia? Como está cifrado, no se puede comprobar si contiene scripts u otro contenido activo. Su confirmación se registra con su nombre.",
    gapPages: "En las páginas {pages}.",
    gap: {
      reader_partial:
        "El lector de documentos solo ha procesado parte del contenido: faltan algunas páginas o secciones (errores: {count}).",
      ocr_failed:
        "El reconocimiento de texto (OCR) ha fallado en parte del documento: falta el texto de esas páginas (errores: {count}).",
      pictures_unread:
        "Imágenes no leídas: {count}. Se ha superado el número máximo de imágenes por documento, no se pueden describir o no se ha configurado ninguna descripción de la imagen. No se cuentan los iconos pequeños ni las imágenes que se repiten una y otra vez (como un logotipo en cada diapositiva).",
      pages_without_text:
        "Páginas sin texto: {count}. En blanco o un escaneo que el reconocimiento de texto no ha podido leer.",
      pages_unknown: "No se han podido contar sus páginas, por lo que no se puede comprobar si se han leído todas.",
      notes_unread: "Diapositivas cuyas notas del ponente no se han podido leer: {count}.",
      formulas_without_value:
        "Celdas con una fórmula pero sin resultado guardado: {count}. Academy no calcula fórmulas: abra el archivo en su programa, guárdelo y vuelva a enviarlo.",
    },
    progress: {
      bytes: "{done} de {total} leídos",
      bytesSoFar: "{done} leídas hasta ahora",
      rows: "Filas {done} de {total}",
      rowsSoFar: "{done} filas hasta ahora",
      pages: "Página {done} de {total}",
      pagesSoFar: "{done} páginas vistas",
    },
    structureOnly:
      "Un documento sobre personas: solo se guarda su estructura (sus partes y campos y lo que significan), sin valores ni personas.",
    reason: {
      review_required:
        "Espera a su modelo de revisión: en el modo de protección los documentos solo se leen a través de él. Configúrelo en Protección de datos.",
      review_changed:
        "En espera: la dirección o el certificado de su modelo de revisión cambió desde que se confirmó. Vuelva a confirmarlo en Protección de datos.",
      review_failed:
        "En espera: su modelo de revisión no está disponible. Ningún otro modelo lee en su lugar; se vuelve a intentar en breve.",
      review_managed_changed:
        "En espera: el servidor del modelo de revisión que la plataforma aloja para usted cambió. La plataforma lo revisa; mientras tanto puede desactivarlo en Protección de datos y usar el suyo.",
      review_managed_failed:
        "En espera: el modelo de revisión que la plataforma aloja para usted no está disponible. Ningún otro modelo lee en su lugar; se vuelve a intentar en breve.",
      protection_review: "Modo de protección: solo se conservó la estructura; una persona la aprueba antes de usarla.",
      review_expired:
        "Esperó siete días su análisis: su texto se eliminó. Se vuelve a leer en la próxima sincronización de la fuente.",
      structure_leak: "La descripción de la estructura parece repetir un valor del original. Revísala antes de usarla.",
      structure_unrecognised:
        "Omitido: un documento sobre personas cuya estructura no se pudo reconocer con seguridad. No se guarda ni su texto ni una descripción.",
      people_partial:
        "Se eliminaron datos personales, pero el documento es más largo de lo que alcanzó su búsqueda. Revísalo antes de usarlo.",
      personal_data:
        "Omitido: trata sobre personas (una candidatura, un expediente de personal, una evaluación o similar). No se guarda ni su texto ni un resumen.",
      excluded_by_admin: "Excluido por un administrador.",
      skipped_by_admin: "Omitido por un administrador: no se analiza de nuevo, aunque cambie en su fuente.",
      content_type_unsupported: "Este tipo de contenido todavía no se procesa.",
      file_type_unsupported: "Este tipo de archivo no se puede leer.",
      file_type_mismatch: "El contenido del archivo no corresponde a su nombre, por lo que no se ha leído.",
      table_unreadable:
        "No se ha podido leer la tabla: su contenido no es una hoja válida (o declara un tipo de documento).",
      table_reader_failed:
        "El lector de tablas de la plataforma falló con este archivo; la causa no es el archivo en sí. El operador de la plataforma ve el motivo en el registro.",
      table_too_large:
        "La tabla es demasiado grande para leerse dentro de los límites de memoria y tiempo de la plataforma.",
      unpacked_too_large:
        "El archivo se descomprime en más de lo que permite la plataforma, por lo que no se ha leído.",
      image_too_large: "La imagen tiene más píxeles de los que permite la plataforma, por lo que no se ha leído.",
      active_content:
        "El archivo contiene algo que se ejecuta o se inicia (macros, scripts, programas incrustados), por lo que no se ha leído.",
      malware_found: "El antivirus ha encontrado malware en el archivo. Se ha eliminado sin leerlo.",
      scanner_unavailable: "El antivirus no estaba disponible; el archivo se leerá en la próxima sincronización.",
      no_speech_recognition:
        "La organización no tiene conectado un reconocimiento de voz propio, por lo que la grabación no se ha escuchado. Conecta uno en Integraciones → IA.",
      media_too_long: "La grabación es más larga de lo que permite la plataforma, por lo que no se ha leído.",
      instructions_suspected:
        "El texto parece dar instrucciones a una IA o contiene texto oculto. Revísalo antes de usarlo.",
      unreadable: "No se pudo leer el archivo.",
      encrypted:
        "El archivo está cifrado o protegido con contraseña, por lo que no se ha podido leer. Guárdalo sin protección y vuelve a subirlo.",
      ocr_failed: "El reconocimiento de texto (OCR) ha fallado en este archivo, por lo que no se ha leído nada.",
      reader_unavailable:
        "El lector de documentos no estaba disponible; se volverá a leer en la próxima sincronización.",
      empty: "El documento no contiene texto.",
      refused: "El análisis fue rechazado.",
      bad_analysis: "El análisis no dio ningún resultado utilizable.",
      analysis_failed: "El análisis falló.",
      analysis_retrying: "Un intento de análisis falló; se volverá a intentar en unos minutos.",
      analysis_timeout_retrying:
        "El modelo de lenguaje tardó demasiado en responder; el análisis se volverá a intentar en unos minutos.",
      analysis_timeout:
        "El análisis superó una y otra vez su límite de tiempo y se abandonó. Revisa el modelo de revisión o el modelo de lenguaje y vuelve a analizar el documento.",
      budget_exhausted:
        "El presupuesto de IA de la organización para hoy se ha agotado; el análisis continuará mañana.",
      ai_not_connected:
        "Esperando un modelo de lenguaje: el análisis empieza en cuanto un administrador conecte uno en Integraciones.",
      not_delivered:
        "El conector no pudo entregarlo (consulte la última sincronización de la fuente); se pedirá de nuevo cuando cambie, o vuelva a analizarlo.",
      limit_documents:
        "Se alcanzó el límite de documentos de su organización; se incorporará en una sincronización posterior cuando haya espacio.",
      limit_storage:
        "Se alcanzó el límite de almacenamiento de su organización; se incorporará en una sincronización posterior cuando haya espacio.",
      limit_file_reads: "Se agotaron los archivos que se pueden leer hoy; se leerá en una sincronización posterior.",
      copy_protected:
        "El PDF está cifrado y quizá solo restrinja la copia. No se puede comprobar si contiene scripts u otro contenido activo porque está cifrado. Se leerá en cuanto un administrador confirme que su organización puede usar su contenido (un archivo subido: en cuanto se suba de nuevo con esa confirmación); si necesita una contraseña para abrirse, queda excluido.",
    },
    types: {
      policy: "Política",
      process: "Proceso",
      guide: "Guía",
      product: "Producto",
      faq: "FAQ",
      onboarding: "Incorporación",
      training: "Formación",
      minutes: "Acta",
      template: "Plantilla",
      other: "Otro",
    },
    value: {
      high: "Alto",
      medium: "Medio",
      low: "Bajo",
      none: "Ninguno",
    },
    sensitivityLevel: {
      internal: "Interno",
      confidential: "Confidencial",
      personal: "Personal",
    },
    noSummary: "Sin resumen.",
    trainingValue: "Valor formativo",
    sensitivity: "Sensibilidad",
    restricted: "Permisos",
    restrictedYes: "Tiene permisos propios en la fuente",
    department: "Departamento",
    validity: "Vigencia",
    version: "Versión",
    validityProposed: "Leído por la IA y aún sin confirmar: no surtirá efecto hasta que lo confirme.",
    validityConfirmed: "Confirmado",
    validityEdit: "Confirme la versión y la validez",
    validityFrom: "Válido a partir del",
    validityUntil: "Válido hasta",
    validityVersion: "Versión",
    validityConfirm: "Confirmar",
    validityCancel: "Cancelar",
    language: "Idioma",
    passages: "Pasajes",
    duplicate: "Duplicado",
    duplicateYes: "El mismo texto está en otro documento",
    nearDuplicate: "Casi igual",
    nearDuplicateOf: "Casi el mismo texto que «{title}»",
    readers: "Lectores (según la fuente)",
    labels: "Etiquetas",
    accessUnknown: "La fuente no lo indica: se aplica el público de la fuente",
    modified: "Modificado",
    analysed: "Analizado",
    original: "Original",
    release: "Aprobar",
    exclude: "Excluir",
    excludeConfirm: "¿Excluir este documento? Se eliminan sus pasajes.",
    reanalyse: "Volver a analizar",
    reread: "Volver a leer",
    rereadConfirm:
      "¿Volver a leer este documento desde su fuente, desde el principio? Lo que esté en curso se detiene y se analiza de nuevo (con la IA de tu organización).",
    viewOriginal: "Ver original",
  },
  review: {
    intro:
      "Aquí esperan los documentos confidenciales y los que tienen permisos propios en su fuente. Apruébelos para el público de su fuente o exclúyalos.",
    empty: "Nada que revisar.",
  },
  topics: {
    intro:
      "El análisis propone una estructura de temas. Edítela y después confírmela: los temas confirmados se convierten en las competencias de su organización, que usan las lecciones y los itinerarios de aprendizaje, y los documentos se clasifican en ellos.",
    proposedTitle: "Propuestos",
    proposedIntro: "Cambie el nombre, anide, fusione o elimine las propuestas y después confírmelas.",
    noProposals: "No hay propuestas.",
    confirmedTitle: "Confirmados",
    noConfirmed: "Todavía no hay temas confirmados.",
    confirm: "Confirmar todo",
    confirmed:
      "{count, plural, one {# tema confirmado} other {# temas confirmados}}. Los documentos se están clasificando en ellos.",
    propose: "Volver a proponer",
    proposalAsked: "Se está elaborando una propuesta a partir de los documentos analizados hasta ahora.",
    proposing: "Se está proponiendo una estructura de temas…",
    filing: "Los documentos se están clasificando en los temas confirmados…",
    documents: "{count, plural, =0 {ningún documento} one {# documento} other {# documentos}}",
    name: "Nombre",
    parent: "Dentro de",
    noParent: "Nivel superior",
    mergeInto: "Fusionar con",
    merge: "Fusionar",
    deleteConfirm: "¿Eliminar el tema {name}? Sus documentos se conservan.",
    add: "Nuevo tema",
    addButton: "Añadir",
  },
  map: {
    title: "Mapa del conocimiento",
    totals:
      "{documents, plural, one {# documento} other {# documentos}}: {ready} listos, {review} por revisar, {excluded} excluidos",
    usage: "IA este mes: {tokens} tokens en {calls} llamadas",
    documents: "{count, plural, one {# documento} other {# documentos}}",
    highValue: "{count} con alto valor formativo",
    review: "{count} por revisar",
    conflicts: "{count, plural, one {# contradicción} other {# contradicciones}} entre documentos",
    fresh: "{percent} % actualizados",
    unfiled: "{count, plural, one {# documento no está} other {# documentos no están}} en ningún tema.",
  },
  search: {
    onlySource: "solo la fuente «{name}»",
    fromSource: "Fuente: {name}",
    names: {
      live: "Nombres leídos en directo de la fuente para ti; la Academia no los guarda.",
      hidden:
        "Nombres eliminados: la fuente no indica quién puede leerlo, no estás entre esas personas o no respondió.",
    },
    showAll: "Mostrar el pasaje completo",
    showLess: "Mostrar menos",
    label: "Buscar en el conocimiento",
    placeholder: "Buscar pasajes por palabras o por significado…",
    search: "Buscar",
    searching: "Buscando…",
    hybrid: "Encontrado por palabras y por significado.",
    textOnly: "Encontrado solo por palabras (configure los embeddings en Integraciones para buscar por significado).",
    none: "No se encontró nada en los documentos aprobados.",
    matchedBy: {
      text: "Palabras",
      vector: "Significado",
      both: "Palabras y significado",
    },
    pick: "Usar",
    picked: "Elegido",
  },
  passages: {
    title: "Pasajes guardados ({count})",
    intro:
      "Lo que el portal guarda de este documento, completo y en orden, para comprobar que llegaron todas las filas y páginas. La lectura queda registrada.",
    number: "Pasaje {n}",
    more: "Cargar más",
    download: "Guardar todo como archivo de texto",
  },
} satisfies Widen<typeof en>;
