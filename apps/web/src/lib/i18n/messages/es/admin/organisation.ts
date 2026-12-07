// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../../en/admin/organisation";
import type { Widen } from "../../../types";

export default {
  organisation: {
    parts: {
      general: "General",
      page: "Página pública",
      legal: "Textos legales",
      branding: "Aspecto del portal",
      domain: "Dominio propio",
      minors: "Menores de edad",
    },
    title: "Perfil",
    hint: "El nombre y la descripción de su organización aparecen en su página pública, en el directorio de proveedores, al iniciar sesión, en las insignias y en los correos.",
    name: "Nombre",
    slug: "La dirección de su página no cambia al cambiar el nombre: /o/{slug}",
    region: {
      label: "País de los números de teléfono",
      hint: "{country}. Los números de teléfono escritos como se marcan allí, sin + ni 0 inicial, se reconocen y se ocultan en las preguntas a la IA y en los documentos de sus fuentes de conocimiento.",
      hintSeat: "Código de dos letras, p. ej. DE o FR. Sin código, cuenta su sede: {country}.",
      hintNone:
        "Código de dos letras, p. ej. DE o FR. Sin código, los números de teléfono solo se reconocen por su forma: con + o un 0 inicial, o escritos en grupos.",
    },
    timeZone: {
      label: "Zona horaria de la organización",
      hint: "El mes del plan, las estadísticas y los plazos de la organización se rigen por esta zona. Las nuevas conexiones de RR. HH. empiezan en ella.",
      earlier: "En {zone}, los días y el mes de la organización empiezan {hours} h antes que ahora.",
      later: "En {zone}, los días y el mes de la organización empiezan {hours} h más tarde que ahora.",
      same: "En {zone}, los días y el mes de la organización empiezan a la misma hora que ahora.",
      confirm: "Cambiar la zona horaria",
    },
    tagline: "Descripción breve",
    taglineHint:
      "Una o dos frases para la cabecera de su página y el directorio de proveedores. Quedan {count} caracteres.",
    about: "Sobre nosotros (opcional)",
    aboutHint: "Una presentación más extensa. Separe los párrafos con una línea en blanco.",
    saved: "Perfil guardado.",
    unsaved: "Cambios sin guardar",
    publish: {
      title: "Página pública",
      hint: "Una página de presentación con su logo, descripción, cursos públicos y formadores, que también aparece en el directorio de proveedores. La ven las personas que han iniciado sesión en la plataforma; cualquier otra persona se registra primero.",
      label: "Publicar la página",
      address: "Dirección:",
      online: "En línea",
      offline: "No publicada",
      view: "Abrir página",
      on: "Su página está en línea.",
      off: "Su página no está en línea.",
      internal:
        "Su organización utiliza la Academy únicamente para su personal, por lo que no tiene página pública. El logotipo y las descripciones que figuran a continuación seguirán apareciendo en su portal.",
    },
    audience: {
      title: "¿Quién utiliza la Academy?",
      hint: "Tanto si solo forma a su personal como si también a personas externas, esto determina lo que le ofrece el portal: una página pública; los precios y las ventas solo se aplican a participantes externos, y solo en ese caso necesitará sus propios textos legales.",
      unconfirmed: "Por favor, compruebe",
      confirmedBy: "Confirmado por {name} el {date}.",
      someone: "Un antiguo administrador",
      kinds: {
        internal: "Solo personal interno",
        external: "Con participantes externos",
      },
      hints: {
        internal:
          "Empleados, aprendices, becarios y otras personas que trabajan para usted, incluidos los autónomos. Sin página pública, sin precios, sin ventas.",
        external:
          "También clientes o alumnos externos, gratuitos o de pago: página pública, precios y ventas, con sus propios textos legales.",
      },
      staffInformed:
        "Nosotros mismos informamos a nuestro personal sobre cómo se tratan sus datos (por ejemplo, en nuestro aviso de privacidad para empleados).",
      save: "Guardar",
      confirm: "Confirmar",
      globalAdminsOnly: "Un administrador global lo confirmará o lo modificará.",
      leaving: {
        title: "Cambio a acceso exclusivo para nuestro personal:",
        page: "Su página pública dejará de estar disponible.",
        prices:
          "Ofertas con precio: {count}. Se eliminan sus precios; los cursos públicos y las sesiones en directo pasan a ser internos.",
        noNew: "A partir de ahora, nadie de fuera podrá inscribirse ni comprar.",
        learners:
          "Alumnos externos: {count}. Conservarán lo que hayan comprado o reservado; los reembolsos, las facturas y los pagos seguirán su curso.",
        subscriptions: "Suscripciones activas: {count}. Cancélelas primero.",
      },
      employeeNotice: "Su aviso de privacidad para empleados (opcional)",
      employeeNoticeHint:
        "Un enlace a su propio aviso, por ejemplo, en su intranet. Los avisos de sus miembros incluyen este enlace junto a la política de privacidad de la plataforma. Si no dispone de uno, se indicará que su organización es responsable de sus datos en el ámbito laboral.",
      employeeNoticeSaved: "Guardado.",
    },
    mascot: {
      parts: {
        choice: "Selección",
        names: "Nombre y descripción",
        pictures: "Imágenes",
        speech: "Discurso",
        remove: "Eliminar",
        rightsFirst: "Para añadir archivos de sonido, primero confirme los derechos en la sección «Imágenes».",
        removeHint: "Elimina tu conjunto de mascotas; la mascota predeterminada de la plataforma ocupará su lugar.",
      },
      title: "Aspecto del compañero de aprendizaje",
      hint: "Cómo se muestra el compañero de aprendizaje de IA a su personal. Siempre aparece etiquetado como «IA».",
      operator: "Mascota",
      operatorHint: "La figura de la plataforma, con sus expresiones faciales y poses.",
      neutral: "Neutro",
      neutralHint: "Una figura sencilla sin personalidad.",
      saved: "Guardado. Tu equipo lo verá la próxima vez que abra el portal.",
      own: "Mascota propia",
      ownHint: "La figura propia de su organización, que se configura a continuación.",
      ownNoFeature: "Su plan no incluye una mascota propia. Los dos planes superiores sí la incluyen.",
      ownGlobalOnly: "Solo los administradores globales pueden elegir y cambiar la mascota propia.",
      fallbackPlan:
        "Su plan ya no incluye una mascota propia, por lo que sus empleados ven la figura de la plataforma. Su configuración se conserva y volverá a mostrarse en cuanto su plan la incluya.",
      fallbackNoSet: "Mientras no subas imágenes, tus usuarios verán la figura predeterminada.",
      fallbackBlocked:
        "Si la plataforma ha bloqueado tu mascota, tus usuarios verán la mascota de la plataforma hasta que se levante el bloqueo. La configuración se mantiene.",
      blocks: {
        title: "Solicitar revisión\nBloqueado por la plataforma",
        intro:
          "La plataforma ha bloqueado lo indicado aquí. Su público no lo ve mientras dure el bloqueo; no se elimina ni se modifica nada de su mascota. Solo la plataforma puede levantar un bloqueo.",
        set: "Mascota completa: su equipo ve la figura predeterminada de la plataforma.",
        slot: "Imagen {slot}: su equipo ve una imagen de su conjunto o la figura neutra.",
        speech: "Bucle de voz {variant}: tu público no lo ve ni lo oye.",
        since: "Desde {date}",
        reason: "Motivo: {facts}",
        law: "Fundamento: la ley, {rule}",
        terms: "Fundamento: las condiciones de uso, {rule}",
        statement:
          "Exposición de motivos n.º {ref}, enviada también a sus administradores globales por correo electrónico.",
        change:
          "Puede seguir modificando las imágenes de su mascota. Las imágenes o bucles de voz que sustituya permanecerán bloqueados hasta que la plataforma lo levante. También puede dejar todo como está y solicitar una revisión.",
        review: "Solicitar revisión",
        previewOnlyYou:
          "Bloqueado: solo usted ve esta vista previa, como administrador global. Las personas de su organización no la ven.",
      },
      set: {
        title: "Su propia mascota",
        intro:
          "El nombre y las imágenes de su personaje. Sus contactos solo lo verán si selecciona «Mascota propia» más arriba. Si un espacio no tiene imagen, se mostrará una de su conjunto, luego el personaje neutro y nunca el de la plataforma.",
        none: "Asigne primero un nombre a su personaje; a continuación, añada sus imágenes.",
        name: "Nombre",
        nameHint: "Tal y como aparece escrito, p. ej., en pantalla.",
        spokenName: "Nombre pronunciado",
        spokenNameHint: "Escríbelo tal como suena si se pronunciara de forma incorrecta.",
        save: "Guardar",
        saved: "Guardado.",
        readOnly: "Solo los administradores globales pueden modificar la mascota.",
        noFeature:
          "Si su plan no incluye una mascota propia, podrá ver y eliminar el conjunto, pero no añadir elementos.",
      },
      about: {
        title: "Acerca de la figura",
        hint: "Descripción de su figura, personalidad y una breve historia, por idioma. El asistente de aprendizaje la usa cuando se le pregunta quién es. Sigue siendo una IA y así lo afirma.",
        rules: "Texto sin formato, máximo {max} caracteres por idioma. No se admite HTML, enlaces ni direcciones web.",
        save: "Guardar texto",
      },
      rights: {
        label: "Somos titulares de los derechos sobre estas imágenes.",
        hint: "Confírmalo antes de cada subida; se registrará junto con el conjunto y en el log de auditoría.",
        needed: "Confirme primero que su organización posee los derechos sobre estas imágenes.",
      },
      folder: {
        title: "Subir una carpeta",
        hint: "Elija una carpeta con imágenes cuyo nombre coincida con el de sus ranuras, p. ej., emoji.smile.png o role.courses.portrait.png (formatos PNG, WebP o JPEG, con un tamaño máximo de 15 MB y 4.096 píxeles cada una). Los bucles de voz deben colocarse en carpetas como speech.nod/, cada una con su archivo WebM, su sprite y su archivo timing.json. Todo se publicará al mismo tiempo al final.",
        choose: "Seleccionar carpeta",
        plan: "Se han omitido las imágenes {pictures}, los bucles de voz {speech} y {skipped}.",
        done: "{done}: las imágenes y los bucles de voz están activos.",
        nothing: "No se ha podido utilizar nada de esta carpeta.",
        failed: "No se han podido utilizar los siguientes:",
        skipped: "Omitido",
        skippedUnknown: "no es el nombre de una ranura",
        skippedTwice: "una segunda imagen para la misma ranura",
        skippedSpeech:
          "Cada bucle de voz debe contener exactamente un archivo WebM, un sprite y el archivo timing.json.",
        skippedFolder: "no es una carpeta de bucles de voz",
        badTiming: "El archivo timing.json no se puede leer.",
        draftOpen: "La subida de una carpeta anterior no se completó.",
        dropDraft: "Descartarlo",
      },
      slots: {
        title: "Imágenes",
        summary: "{slots} ranuras, {speech} bucles de voz, {kb} KB.",
        none: "Aún no hay imágenes.",
        empty: "Vacío",
        fallsBack: "Muestra {slot}",
        neutral: "la figura neutra",
        replace: "Reemplazar",
        editAlt: "Texto alternativo",
        remove: "Eliminar",
        confirmRemove: "¿Desea eliminar la imagen de {slot}? En ese caso, sus usuarios verán {fallback}.",
        blocked: "Bloqueado por la plataforma",
        altHint:
          "Describe la imagen para las personas que no pueden verla. {name} representa el nombre de su figura. Como máximo 200 caracteres con el nombre incluido. Se requiere inglés.",
        cancel: "Cancelar",
        groups: {
          emoji: "Estados de ánimo",
          pose: "Posturas",
          role: "Áreas",
          portrait: "Retrato",
          symbol: "Símbolos",
        },
      },
      speech: {
        title: "Bucles de voz",
        hint: "Selecciona la carpeta del bucle: archivo WebM (VP9 con canal alfa, cuadrado), sprite y timing.json.",
        empty: "Ninguno",
        frames: "{frames} fotogramas, {ms} ms, {size} px",
        confirmRemove: "¿Desea eliminar el bucle de voz {variant}?",
        blocked: "Bloqueado por la plataforma",
      },
      remove: {
        button: "Eliminar mascota",
        confirm:
          "¿Desea eliminar su propia mascota con todas sus imágenes? A partir de ese momento, su personal verá la figura predeterminada de la plataforma. Esta acción no se puede deshacer.",
      },
    },
    logo: {
      title: "Logo",
      pageTitle: "Logotipo en la página pública",
      hint: "JPEG, PNG o WebP, hasta 2 MB. Funciona mejor un logo ancho sobre fondo transparente o blanco.",
      upload: "Subir logo",
      replace: "Reemplazar logo",
      remove: "Quitar",
      uploading: "Subiendo…",
      saved: "Logo guardado.",
    },
    contact: {
      title: "Contacto y enlaces",
      hint: "Todo es opcional. Se muestra en su página pública. Utilice direcciones https: el sitio web solo muestra esas.",
      website: "Sitio web",
      email: "Correo",
      phone: "Teléfono",
      links: "Más enlaces",
      linkLabel: "Etiqueta, p. ej. LinkedIn",
      linkUrl: "Dirección",
      addLink: "Añadir enlace",
    },
    withdrawal: {
      title: "Confirmaciones de desistimiento",
      hint: "Antes de que alguien adquiera el contenido de su curso digital, debe marcar dos casillas distintas: su consentimiento expreso para que usted comience a suministrarlo antes de que finalice el plazo de desistimiento de 14 días, y que pierde su derecho de desistimiento una vez que comience el suministro. El correo electrónico de confirmación recoge ambas marcas junto con la hora en que se realizaron.",
      seat: "País de su sede",
      seatHint:
        "Código de dos letras, p. ej., EE o DE. Si no se indica, se tomará el país del vendedor en el mercado: {country}.",
      seatHintNone: "Código de dos letras, p. ej., EE o DE.",
      confirmations: "Pedir ambas confirmaciones antes de la compra",
      required: "Obligatorio para organizaciones con sede en la UE o el EEE, o sin sede indicada.",
      optional:
        "Su sede está fuera de la UE y del EEE: usted decide si los compradores marcan las dos casillas; sin ellas, marcan la casilla única de renuncia.",
    },
    legal: {
      title: "Textos legales",
      howTitle: "Dónde se muestran y cuándo las necesita",
      notSet: "Sin configurar",
      set: "Configurar",
      neededForSales: "Requisitos para las ventas",
      hint: "Sus propios textos legales, enlazados en los lugares donde las personas se registran o le compran. Para cada uno, elija cómo lo proporciona: un enlace a su propia página, una política de Termly (su ID, la dirección del visor o el código de incrustación), o escriba el texto aquí.",
      where:
        "Se mostrarán en el perfil de su organización mientras la página esté publicada. Los usuarios iniciados también los verán en el portal. Si solo forma a su propio personal, no necesita publicarlos.",
      platform:
        "Las condiciones de uso y la política de privacidad de la Academy siempre se aplican y regulan el uso de la propia Academy. Las suyas abarcan lo que usted mismo hace: lo que ofrece y vende, los proveedores de IA con los que se conecta y lo que hace con los datos de sus miembros.",
      selling:
        "Si vendes cursos a consumidores, necesitas un aviso legal, una política de privacidad, condiciones de venta e información sobre el derecho de desistimiento propios.",
      missing:
        "Si su página está en línea y se realizan ventas, pero faltan estos elementos: {documents}, la página permanecerá activa y los nuevos precios se mostrarán tan pronto como se añadan.",
      privacyMissing:
        "Falta su aviso de privacidad. Los avisos de sus miembros solo enlazan con la política de privacidad de la plataforma e indican que la suya aún no está disponible. Añada la suya a continuación: debe explicar cómo utiliza su organización la Academy.",
      view: "Mostrar en su página",
      kind: "Cómo lo ofrece",
      kinds: {
        link: "Enlace",
        termly: "Termly",
        text: "Escríbalo aquí",
      },
      placeholders: {
        link: "https://…",
        termly: "ID de la política de Termly, dirección del visor o código de incrustación",
      },
      write: "Escribir",
      preview: "Vista previa",
      markdownHint:
        "Se admite Markdown: # encabezados, **negrita**, listas, tablas y enlaces. No se admiten imágenes ni código HTML. Quedan {count} caracteres.",
      previewEmpty: "Aún no hay nada que mostrar.",
      previewNote: "El texto publicado mantiene esta estructura; su aspecto se adapta a la página en la que aparece.",
      docs: {
        imprint: "Aviso legal (información del proveedor)",
        privacy: "Aviso de privacidad",
        terms: "Condiciones de participación",
        sales: "Condiciones de venta",
        withdrawal: "Información sobre el derecho de desistimiento",
      },
      hints: {
        imprint: "Nombre, dirección, correo electrónico, número de registro y número de IVA de su organización.",
        privacy:
          "Qué hace con los datos de sus miembros: sus finalidades, los proveedores de IA con los que se conecta, los correos sobre sus ofertas y su proveedor de pagos.",
        terms: "Opcional: normas para participar en tus cursos y clases.",
        sales: "Las condiciones de venta de tus cursos.",
        withdrawal: "El derecho de desistimiento de 14 días para consumidores, con el formulario modelo.",
      },
    },
    trainers: {
      title: "Formadores en la página",
      hint: "Seleccione qué entrenadores aparecen en su página y en qué orden. Solo podrá elegir a los entrenadores que hayan activado su perfil público (Mi cuenta → Perfil → Perfil público de formador).",
      none: "Ningún formador ha activado todavía su perfil público.",
      noneShown: "Todavía no se muestra ningún formador.",
      shown: "{count, plural, one {# formador mostrado} other {# formadores mostrados}}",
      available: "Disponibles",
      show: "Mostrar",
      hide: "Ocultar",
      up: "Subir a {name}",
      down: "Bajar a {name}",
      noHeadline: "Sin título breve",
      photoPrivate: "foto no pública",
    },
  },
} satisfies Widen<typeof en>;
