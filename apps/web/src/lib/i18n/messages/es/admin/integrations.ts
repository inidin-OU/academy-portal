// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../../en/admin/integrations";
import type { Widen } from "../../../types";

export default {
  platforms: {
    title: "Conectar una plataforma de aprendizaje",
    subtitle:
      "Permita que se abran sus cursos desde Moodle, Canvas, Blackboard o Brightspace, y que los resultados se envíen de vuelta automáticamente.",
    duplicate:
      "Su organización ya ha registrado esta plataforma de aprendizaje (el mismo ID de plataforma y el mismo ID de cliente).",
    howTo:
      "Pase estos datos a quien gestione su plataforma de aprendizaje (añadirá Academy como «herramienta LTI 1.3»):",
    loginUrl: "Dirección de inicio de sesión",
    ownLoginUrl: "Dirección de inicio de sesión de esta plataforma:",
    launchUrl: "Dirección de lanzamiento",
    deepLinkUrl: "Dirección del selector de cursos",
    jwksUrl: "Dirección de la clave pública",
    copied: "Copiado",
    connected: "Plataformas conectadas",
    none: "Todavía no hay plataformas conectadas.",
    remove: "Quitar",
    removeConfirm: "¿Quitar {name}? Ya no se podrán abrir cursos desde ahí.",
    addTitle: "Añadir una plataforma",
    addHint: "El administrador de su plataforma obtiene estos valores al añadir Academy.",
    name: "Nombre",
    namePlaceholder: "Nuestro Moodle",
    issuer: "ID de la plataforma (emisor)",
    clientId: "ID de cliente",
    deploymentIds: "ID de implementación",
    deploymentIdsHint: "Si hay varios, sepárelos con comas.",
    authUrl: "Dirección de autorización",
    tokenUrl: "Dirección del token",
    keysUrl: "Dirección de la clave pública (JWKS)",
    add: "Añadir plataforma",
  },
  advanced: {
    intro: "Ajustes que la mayoría de las organizaciones nunca necesitan cambiar.",
    keys: {
      title: "Cifrado",
      subtitle:
        "Las conversaciones con el asistente de IA y las notas de mentoría se guardan cifradas con la clave propia de su organización.",
      empty: "Aún no hay clave. Se crea una automáticamente cuando se guardan los primeros datos privados.",
      version: "Clave {version}",
      states: {
        active: "En uso",
        retired: "Antigua (aún legible)",
        destroyed: "Destruida",
      },
      platformKey: "Gestionada por Academy",
      ownKey: "Su servicio de claves ({host})",
      rotate: "Crear una clave nueva",
      rotated: "La clave {version} ya está en uso.",
      reencrypt: "Volver a cifrar los datos antiguos",
      reencrypted:
        "{count, plural, one {Se volvió a cifrar # elemento} other {Se volvieron a cifrar # elementos}} con la clave actual.",
      byokTitle: "Usar su propio servicio de claves",
      byokHint:
        "Para organizaciones que deben custodiar sus propias claves. Su servicio envuelve y desenvuelve las claves; Academy nunca ve su clave maestra. Si revoca el acceso, los datos dejarán de poder leerse.",
      byokUrl: "Dirección del servicio de claves",
      byokToken: "Token de acceso",
      byokSave: "Usar mi servicio de claves",
      byokSaved: "Su servicio de claves custodia ahora la clave {version}.",
      destroyTitle: "Destruir todas las claves",
      destroyHint:
        "Solo si deja Academy: todos los elementos cifrados dejarán de poder leerse para siempre, también en las copias de seguridad.",
      destroy: "Destruir todas las claves…",
      destroyMeta: "Solo al abandonar Academy. No se puede deshacer.",
      destroyPrompt: "Esta acción no se puede deshacer. Escriba «{phrase}» para confirmar.",
      destroyed: "{count, plural, one {Se destruyó # clave} other {Se destruyeron # claves}}.",
    },
    model: {
      title: "Modelo de aprendizaje",
      subtitle:
        "Academy estima lo bien que cada estudiante domina cada tema. Con suficientes respuestas, ajusta la estimación a sus estudiantes. Los temas con pocos datos usan valores predeterminados razonables.",
      refit: "Actualizar ahora",
      refitting: "Actualizando…",
      result: "{fitted} de {total} temas actualizados a partir de las respuestas de sus estudiantes.",
      empty: "Aún no hay suficientes respuestas: todos los temas usan los valores predeterminados.",
      colTopic: "Tema",
      colPrior: "Ya lo sabía",
      colLearn: "Aprende por intento",
      colSlip: "Despistes",
      colGuess: "Aciertos por suerte",
      colData: "Basado en",
      data: "{learners} estudiantes, {answers} respuestas",
    },
  },
  payments: {
    title: "Pago en línea (Stripe)",
    intro:
      "Conecte la cuenta de Stripe de su organización para que se puedan comprar los cursos de pago. Los compradores pagan en la página segura de Stripe; el curso se abre en cuanto Stripe confirma el pago.",
    statusOwn: "Conectado a {account}",
    statusOwnUnnamed: "Conectado a su cuenta de Stripe",
    statusMarketplace:
      "Los pagos pasan por el marketplace de la plataforma: el dinero entra en la cuenta de Stripe de la plataforma y la factura la emite la plataforma.",
    statusMarketplaceNotReady:
      "Vende a través del marketplace, pero la plataforma aún no ha conectado una cuenta de Stripe. Los cursos de pago todavía no se pueden comprar.",
    statusNoWay:
      "La plataforma no permite vender a su organización por ahora. Los cursos de pago no se pueden comprar.",
    statusNone: "Sin conectar. Todavía no se pueden comprar cursos de pago.",
    live: "Modo real",
    test: "Modo de prueba",
    keyHint: "Clave {hint}",
    step1: "En el panel de Stripe, abra Desarrolladores → Claves de API y copie la clave secreta.",
    step2: "Abra Desarrolladores → Webhooks → Añadir endpoint, pegue esta dirección y seleccione estos eventos:",
    step3: "Guarde el endpoint y copie su secreto de firma.",
    webhookUrl: "Dirección del webhook",
    events: "Eventos",
    secretKey: "Clave secreta",
    secretKeyPlaceholder: "sk_live_…",
    secretKeyKeep: "Déjelo vacío para conservar las claves guardadas.",
    webhookSecret: "Secreto de firma del webhook",
    webhookSecretPlaceholder: "whsec_…",
    smallBusiness: "No cobramos IVA",
    smallBusinessHint:
      "Por ejemplo, según el régimen de pequeñas empresas de su país. Stripe Tax queda desactivado. Escriba abajo lo que debe figurar en la factura; la norma aplicable depende de su país.",
    vatNote: "Por qué no se aplica el IVA",
    vatNoteHint:
      "Se muestra a los compradores debajo de cada precio, después de «Precio total. El vendedor no aplica IVA.»: la norma que le exime, tal y como la denomina su país. Máximo 300 caracteres.",
    vatNotePlaceholder: "Por ejemplo, la normativa para pymes de su país.",
    invoiceNote: "Nota en cada factura",
    invoiceNoteHint:
      "Su propio texto al pie de cada factura, p. ej. por qué no se cobra IVA. Como máximo 500 caracteres.",
    invoiceNotePlaceholder: "p. ej. la nota que su país exige a las pequeñas empresas",
    automaticTax: "Añadir el IVA con Stripe Tax",
    automaticTaxHint: "Active primero Stripe Tax en su panel de Stripe. Así, los precios incluirán el impuesto.",
    invoices:
      "Stripe emite una factura a su nombre por cada compra, con la dirección y el NIF-IVA de quien compra. Los estudiantes la encuentran en «Compras y facturas».",
    connect: "Conectar Stripe",
    change: "Modificar claves y configuración fiscal",
    save: "Guardar",
    saving: "Comprobando con Stripe…",
    saved: "Guardado. Stripe aceptó la clave.",
    savedOptions: "Guardado.",
    disconnect: "Desconectar",
    disconnectConfirm: "¿Desconectar Stripe? No se podrán comprar cursos de pago hasta que lo vuelva a conectar.",
    disconnected: "Stripe se ha desconectado.",
    testCard: "Para probarlo, use claves de prueba (sk_test_…) y la tarjeta 4242 4242 4242 4242.",
    routeTitle: "Cómo vende su organización",
    route: {
      own: "Con su propia cuenta de Stripe",
      marketplace: "A través del marketplace de la plataforma",
    },
    routeHint: {
      own: "El dinero le llega directamente y Stripe emite las facturas a su nombre. El pago contra factura y los paquetes de cursos solo funcionan así.",
      marketplace: "No necesita una cuenta de Stripe propia: la plataforma cobra los pagos y emite las facturas.",
    },
    routeSaved: "Guardado.",
    ownNotAllowed:
      "En esta plataforma las organizaciones venden a través del marketplace de la plataforma; no está prevista una cuenta de Stripe propia.",
  },
  integrations: {
    speechTitle: "Reconocimiento de voz",
    speechAbout:
      "Convierte la voz en texto: subtítulos en directo en las sesiones y transcripciones de vídeos. Use la API Whisper de OpenAI o su propio servidor Whisper compatible con OpenAI, para que la voz no salga de su infraestructura.",
    speechWhere: "OpenAI: platform.openai.com → API keys.",
    speechOwn: "Servidor propio (compatible con OpenAI)",
    speechEndpoint: "Dirección del servidor",
    speechEndpointHint:
      "Su dirección base, p. ej. https://whisper.example.com; debe responder en /v1/audio/transcriptions.",
    speechKeyOptional: "Clave API (si su servidor la pide)",
    speechOwnKeyHint: "Déjela vacía si su servidor acepta peticiones sin clave.",
    speechModel: "Modelo",
    speechModelHint: "whisper-1 en OpenAI; en su propio servidor, el nombre del modelo que ejecuta (p. ej. large-v3).",
    speechModelIs: "Modelo {model}",
    embeddingsTitle: "Embeddings",
    embeddingsAbout:
      "Convierte los fragmentos de sus fuentes de conocimiento en vectores para buscar por significado y detectar casi duplicados y contradicciones. Use OpenAI, Mistral o su propio servidor compatible con OpenAI (Ollama, Text Embeddings Inference), para que los documentos no salgan de su infraestructura. Cambiar de modelo vuelve a calcularlo todo.",
    embeddingsWhere:
      "OpenAI: platform.openai.com → API keys. Mistral: https://api.mistral.ai con el modelo mistral-embed.",
    embeddingsOpenai: "OpenAI",
    embeddingsEndpoint: "Dirección del servidor",
    embeddingsEndpointHint:
      "Su dirección base, p. ej. https://api.mistral.ai o https://embeddings.example.com; debe responder en /v1/embeddings.",
    embeddingsKeyOptional: "Clave API (si el servidor la necesita)",
    embeddingsOwnKeyHint: "Déjela vacía si su servidor acepta peticiones sin clave.",
    embeddingsModel: "Modelo",
    embeddingsModelHint:
      "text-embedding-3-small en OpenAI, mistral-embed en Mistral; en su propio servidor, el nombre de su modelo (p. ej. bge-m3).",
    embeddingsModelIs: "Modelo {model}",
    llmTitle: "Modelo de lenguaje",
    llmAbout:
      "Las funciones de IA de su organización funcionan con él: las preguntas de práctica, los borradores de respuestas tras las sesiones en directo, los guiones de vídeo y el análisis de las fuentes de conocimiento con borradores de cursos. Conecte la cuenta de su organización en Anthropic, OpenAI, Mistral AI o Google Gemini, o su propio servidor compatible con OpenAI (p. ej. Azure OpenAI, vLLM, Ollama). Los textos solo van al proveedor que elija; el uso se factura en su cuenta de ese proveedor. La excepción es el compañero de aprendizaje con IA («Preguntar a la IA»): atiende a estudiantes de todas las organizaciones y funciona con la IA de la plataforma.",
    llmMissing:
      "Aún no está conectado: las preguntas de práctica y todas las herramientas de IA están desactivadas para su organización. El compañero de aprendizaje con IA funciona con la IA de la plataforma y no lo necesita.",
    llmVendor: "Proveedor",
    llmCompatible: "Servidor propio (compatible con OpenAI)",
    llmWhere: {
      anthropic: "Anthropic: console.anthropic.com → API keys.",
      openai: "OpenAI: platform.openai.com → API keys.",
      mistral: "Mistral AI: console.mistral.ai → API keys.",
      gemini: "Google Gemini: aistudio.google.com → Get API key.",
    },
    llmEndpoint: "Dirección del servidor",
    llmEndpointHint:
      "Su dirección base, p. ej. https://llm.example.com, o para Azure OpenAI https://<resource>.openai.azure.com/openai/v1; las peticiones van a …/v1/chat/completions.",
    llmKeyOptional: "Clave API (si su servidor la necesita)",
    llmOwnKeyHint: "Déjela vacía si su servidor acepta peticiones sin clave.",
    llmModel: "Modelo",
    llmModelHint: "El nombre exacto del modelo, tal como lo indica el proveedor.",
    llmOwnModelHint:
      "El nombre del modelo que ejecuta su servidor (p. ej. llama-3.3-70b-instruct; en Azure OpenAI, el nombre de la implementación).",
    llmModelIs: "Modelo {model}",
    llmKeyGuide: "Cómo crear la clave se explica en la guía de arriba.",
    models: {
      check: "Comprobar",
      reload: "Cargar modelos",
      loading: "Cargando modelos …",
      first: "«Comprobar» verifica la clave con el proveedor y carga los modelos que puede usar con ella.",
      storedHint: "«Cargar modelos» pide los modelos con la clave guardada, por ejemplo para elegir uno más reciente.",
      count: "{count, plural, one {# modelo adecuado} other {# modelos adecuados}}, el más reciente primero.",
      option: "{model} ({date})",
      other: "Introducir otro modelo…",
      otherLabel: "Nombre del modelo",
      unlisted: "Este servidor no muestra sus modelos: introduzca el nombre.",
      none: "El proveedor no indica ningún modelo adecuado para esta clave: introduzca el nombre.",
    },
    llmGuide: {
      title: "Cómo configurar {vendor}",
      intro:
        "Configure la cuenta y el contrato con el proveedor en nombre de su organización y pegue usted mismo la clave aquí; no la comparta con nadie. Los nombres de las opciones en las consolas de los proveedores pueden cambiar.",
      ownServer: "Azure OpenAI o su propio servidor",
      pick: "Después, haga clic en «Comprobar» y elija uno de la lista en «Modelo».",
      steps: {
        account: "Cuenta",
        project: "Proyecto o workspace",
        key: "Clave",
        region: "Ubicación de los datos",
        limit: "Límite de gasto",
        dpa: "Acuerdo de tratamiento de datos",
      },
      anthropic: {
        account:
          "Cree una cuenta para su organización en console.anthropic.com y añada un método de pago o saldo en Billing.",
        project:
          "En Settings → Workspaces, cree un workspace propio para Academy, para que el consumo y los límites queden separados.",
        key: "En el workspace, cree una clave en API Keys, cópiela y péguela abajo; solo se muestra una vez.",
        region:
          "La API de Anthropic no garantiza que las solicitudes se procesen en la UE. Si necesita procesamiento en la UE, elija Mistral AI o Azure OpenAI en una región de la UE.",
        limit: "En Settings → Limits, fije un límite de gasto mensual para el workspace.",
        dpa: "El acuerdo de tratamiento de datos con cláusulas contractuales tipo forma parte de las condiciones comerciales de Anthropic (anthropic.com/legal); archívelo con su documentación.",
      },
      openai: {
        account:
          "Cree una organización en platform.openai.com y añada un método de pago o saldo en Settings → Billing.",
        project: "En Settings → Projects, cree un proyecto propio para Academy.",
        key: "En el proyecto, cree una clave en API keys, cópiela y péguela abajo; solo se muestra una vez.",
        region:
          "Por defecto, OpenAI también procesa solicitudes fuera de la UE. La residencia de datos en Europa se elige al crear un proyecto; OpenAI tiene que habilitarla. Conecte un proyecto así aquí como «Servidor propio (compatible con OpenAI)» con la dirección https://eu.api.openai.com.",
        limit: "En Settings → Limits, fije un presupuesto y un aviso para la organización y el proyecto.",
        dpa: "Formalice el Data Processing Addendum en openai.com/policies/data-processing-addendum mediante el formulario enlazado allí.",
      },
      mistral: {
        account: "Cree una cuenta y una organización en console.mistral.ai y añada un método de pago en Billing.",
        project: "Cree un workspace propio para Academy, para que el consumo y las claves queden separados.",
        key: "En el workspace, cree una clave en API Keys, cópiela y péguela abajo.",
        region:
          "Mistral AI tiene su sede en Francia e indica que aloja los datos de la API en la UE; la ubicación exacta figura en la documentación del proveedor.",
        limit: "Fije un límite de gasto mensual en Billing o Limits.",
        dpa: "El acuerdo de tratamiento de datos forma parte de las condiciones (mistral.ai/terms). Compruebe en los ajustes que sus datos no se usan para entrenamiento y, en caso de duda, pida a Mistral que se lo confirme.",
      },
      gemini: {
        account:
          "Inicie sesión en aistudio.google.com con una cuenta de Google de su organización; la facturación se hace a través de un proyecto de Google Cloud.",
        project:
          "En Get API key, cree o elija un proyecto de Google Cloud propio para Academy y active su facturación: en la UE solo pueden usarse servicios de pago.",
        key: "Cree una clave de API en el mismo proyecto, cópiela y péguela abajo.",
        region:
          "La API de Gemini no permite elegir región; las solicitudes pueden procesarse fuera de la UE. Google solo ofrece regiones de la UE a través de Vertex AI, que no está conectado aquí.",
        limit:
          "En la Google Cloud Console, en Billing → Budgets & alerts, fije un presupuesto con aviso. Un presupuesto solo avisa; no detiene el uso.",
        dpa: "El uso de pago se rige por las condiciones de la API de Gemini (ai.google.dev/gemini-api/terms) junto con el acuerdo de tratamiento de datos de Google; archive ambos con su documentación.",
      },
      compatible: {
        account:
          "Azure OpenAI: en el portal de Azure, cree un recurso de Azure OpenAI o un proyecto de Azure AI Foundry. Servidor propio: ponga en marcha un servidor con una interfaz compatible con OpenAI, por ejemplo, vLLM u Ollama.",
        project: "En Azure, implemente un modelo (deployment); su nombre es el que se introduce abajo como modelo.",
        key: "Azure: copie la clave en Keys and Endpoint e introduzca https://<resource>.openai.azure.com/openai/v1 como dirección del servidor. Servidor propio: su dirección y, si hace falta, su clave.",
        region:
          "Azure: cree el recurso en una región de la UE y elija «Data Zone EU» o «Standard» en esa región como tipo de implementación. Servidor propio: los datos permanecen donde usted lo opere.",
        limit:
          "Azure: en Cost Management, fije un presupuesto con aviso y limite la cuota (tokens por minuto) de la implementación.",
        dpa: "Azure: con su contrato se aplica el Anexo de protección de datos de los productos y servicios de Microsoft (DPA). Servidor propio: si lo opera usted mismo, no interviene ningún otro proveedor.",
      },
    },
    title: "Integraciones",
    intro:
      "Conecte las cuentas propias de su organización (los proveedores de IA tienen su propia pestaña, «Proveedores y tareas»): DeepL (traducción), HeyGen y Synthesia (vídeos con IA) y LiveAvatar (tutor en directo). Las claves se comprueban con el proveedor y se guardan cifradas; el uso se factura en sus cuentas de esos proveedores. Los vídeos generados con IA siempre se marcan como tales para los estudiantes.",
    liveavatarAbout:
      "Tutor en directo en los cursos y presentador de diapositivas: un avatar que habla y responde por voz a partir del contenido del curso o presenta las diapositivas.",
    liveavatarWhere:
      "En LiveAvatar (app.liveavatar.com): Ajustes → clave API. Las sesiones consumen sus créditos de LiveAvatar.",
    deeplAbout:
      "Traduce bajo demanda textos, lecciones, cursos enteros, subtítulos de vídeo y documentos (PDF, Word, PowerPoint) a más de 30 idiomas.",
    deeplWhere:
      "En DeepL: Cuenta → claves API. Las claves gratuitas (terminan en :fx) también sirven, con un límite mensual de caracteres.",
    bflAbout:
      "Imágenes de curso creadas con IA: fotos muy realistas de estudiantes, aulas, puestos de trabajo y más. Funciona en los servidores europeos de Black Forest Labs (Alemania).",
    bflWhere:
      "En el panel de BFL (dashboard.bfl.ai): API keys → crear una clave. Cada imagen consume créditos de su cuenta.",
    openaiAbout:
      "Imágenes de curso creadas con IA mediante OpenAI GPT Image: sigue con precisión descripciones detalladas.",
    openaiWhere:
      "En la plataforma de OpenAI (platform.openai.com): API keys → crear una clave secreta. La generación de imágenes puede requerir una organización verificada.",
    gemini_imageAbout:
      "Imágenes de curso creadas por IA con los modelos de imagen Gemini de Google («Nano Banana»): fuertes en escenas detalladas y texto legible en la imagen.",
    gemini_imageWhere:
      "En Google AI Studio (aistudio.google.com/apikey): cree una clave en un proyecto de Google Cloud con facturación activada y restrínjala a la Gemini API.",
    fireflyAbout:
      "Imágenes de curso creadas por IA con Adobe Firefly, entrenado con contenidos que Adobe puede usar; cada imagen lleva las Content Credentials de Adobe.",
    fireflyWhere:
      "En Adobe Developer Console: su proyecto con la Firefly API → OAuth Server-to-Server → client secret. Introduzca el ID de cliente arriba.",
    pictures: {
      model: "Modelo",
      modelHint: "Se puede cambiar después sin volver a introducir la clave.",
      clientId: "ID de cliente",
      secret: "Client secret",
      price: "Precio por imagen (€)",
      priceHint: "Lo que una imagen cuesta a su organización según su contrato con Adobe.",
      guideTitle: "Cómo configurar {name}",
      guideIntro:
        "Cree la cuenta y el contrato con el proveedor en nombre de su organización y pegue usted mismo la clave aquí; no la comparta. Los nombres en las consolas de los proveedores pueden cambiar.",
      steps: {
        account: "Cuenta",
        key: "Clave",
        region: "Ubicación de los datos",
        cost: "Costes",
        dpa: "Contrato de encargo del tratamiento",
      },
      bfl: {
        account: "Cree una cuenta para su organización en dashboard.bfl.ai y compre créditos (1 crédito = 0,01 $).",
        key: "En API keys, cree una clave, cópiela y péguela abajo.",
        region:
          "La Academy usa el punto de acceso UE de Black Forest Labs (api.eu.bfl.ai); las solicitudes se procesan en la UE.",
        cost: "Se factura por megapíxel; una imagen 16:9 de la Academy cuenta como 2 megapíxeles: FLUX.2 [pro] unos 0,05 €, [max] y [flex] unos 0,10 €, [klein] unos 0,02 €. Las imágenes llevan Content Credentials de Black Forest Labs.",
        dpa: "Las condiciones de tratamiento de datos forman parte de las condiciones de la BFL API (bfl.ai/legal); archívelas con su documentación.",
      },
      openai: {
        account:
          "Cree una organización en platform.openai.com y añada crédito en Settings → Billing; GPT Image puede requerir una organización verificada.",
        key: "En un proyecto propio para la Academy, cree una clave en API keys, cópiela y péguela abajo.",
        region: "Por defecto, OpenAI también procesa solicitudes fuera de la UE.",
        cost: "Por imagen según la calidad elegida: baja unos 0,02 €, media unos 0,07 €, alta unos 0,25 €. Con OpenAI conectado, su moderación gratuita revisa también las imágenes de los demás generadores.",
        dpa: "Firme el Data Processing Addendum en openai.com/policies/data-processing-addendum con el formulario enlazado allí.",
      },
      gemini_image: {
        account:
          "Inicie sesión en aistudio.google.com con una cuenta de Google de su organización y active la facturación de un proyecto de Google Cloud: los modelos de imagen no tienen nivel gratuito y en la UE solo pueden usarse servicios de pago.",
        key: "En Get API key, cree una clave en ese proyecto, restrínjala a la Gemini API, cópiela y péguela abajo.",
        region:
          "La Gemini API no permite elegir región; las solicitudes pueden procesarse fuera de la UE. Cada imagen lleva la marca de agua invisible SynthID de Google.",
        cost: "Por imagen 16:9 según la lista de precios de Google: Nano Banana Pro unos 0,14 €, Nano Banana 3 unos 0,06 €, Nano Banana 2 unos 0,11 €, Nano Banana 2 Lite unos 0,04 €.",
        dpa: "El uso de pago se rige por las condiciones de la Gemini API junto con el anexo de tratamiento de datos de Google; Google no usa los prompts ni las imágenes del uso de pago para mejorar sus productos.",
      },
      firefly: {
        account:
          "Adobe concede las licencias de Firefly Services por contrato. Si la Firefly API no aparece en Adobe Developer Console, consulte a su contacto de Adobe.",
        key: "En Adobe Developer Console (developer.adobe.com/console), cree un proyecto, añada la Firefly API con «OAuth Server-to-Server» y copie el ID de cliente y el client secret («Retrieve client secret») en los campos de abajo.",
        region:
          "Adobe procesa las solicitudes en su propia nube; su contrato con Adobe indica dónde. Cada imagen lleva las Content Credentials de Adobe, que la Academy conserva.",
        cost: "Adobe no publica un precio por imagen: indique lo que una imagen cuesta a su organización según su contrato.",
        dpa: "Las condiciones de tratamiento de datos forman parte de su contrato con Adobe; archívelas con su documentación.",
      },
      order: {
        title: "Orden de los generadores de imágenes",
        intro:
          "Qué generador conectado crea primero una imagen. Las fotos y portadas siguen una lista, las ilustraciones y diagramas la otra; un generador que no está en una lista no se usa para ese tipo. Sin un orden propio, se aplica el de la plataforma.",
        photo: "Fotos y portadas",
        drawing: "Ilustraciones y diagramas",
        own: "Se aplica el orden propio de su organización.",
        platform: "Se aplica el orden de la plataforma.",
        notConnected: "no conectado",
        up: "Subir",
        down: "Bajar",
        remove: "Quitar",
        add: "Añadir {provider}",
        save: "Guardar orden",
        follow: "Usar el orden de la plataforma",
        saved: "Orden guardado.",
      },
    },
    pexelsAbout:
      "Fotos gratuitas de Pexels para portadas de cursos. La foto elegida se descarga; el fotógrafo aparece bajo la portada.",
    pexelsWhere: "Gratis en pexels.com/api: solicite una clave API (sin coste).",
    pixabayAbout:
      "Fotos gratuitas de Pixabay para portadas de cursos. La foto elegida se descarga; el fotógrafo aparece bajo la portada.",
    pixabayWhere: "Gratis en pixabay.com/api/docs: su clave aparece allí una vez que haya iniciado sesión.",
    heygenAbout:
      "Vídeos con avatar a partir de un guion o una plantilla, el Video Agent (un vídeo a partir de un prompt y sus documentos) y traducción a muchos idiomas.",
    heygenWhere: "En HeyGen: Ajustes → API → copie la clave API.",
    heygenNote: "Las cuentas gratuitas de HeyGen son solo para uso privado. Use un plan de pago para la formación.",
    synthesiaAbout:
      "Vídeos con avatar a partir de guiones y plantillas, vídeos de prueba gratuitos con marca de agua y doblaje a muchos idiomas.",
    synthesiaWhere: "En Synthesia: Cuenta → Integraciones → clave API. La API requiere un plan de pago que la incluya.",
    notConnected: "No conectado",
    connectedAs: "Conectado a {account}",
    connected: "Conectado",
    keyHint: "Clave {hint}",
    webhookOn: "Notificaciones activas",
    webhookOff: "Sin notificaciones: los vídeos terminados se consultan cada pocos minutos.",
    apiKey: "Clave API",
    apiKeyReplace: "Introduzca una clave nueva para sustituir la guardada.",
    apiKeyKeep: "Déjelo vacío para conservar la clave guardada; una nueva la sustituye.",
    connect: "Conectar",
    replace: "Sustituir clave",
    apply: "Aplicar",
    checking: "Comprobando con {provider}…",
    saved: "Conectado. {provider} aceptó la clave.",
    disconnect: "Desconectar",
    disconnectConfirm:
      "¿Desconectar {provider}? Los formadores no podrán crear vídeos nuevos con él hasta que lo vuelva a conectar. Los vídeos de la mediateca se conservan.",
    disconnected: "{provider} se ha desconectado.",
  },
} satisfies Widen<typeof en>;
