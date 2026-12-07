// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../../en/admin/channels-hr";
import type { Widen } from "../../../types";

export default {
  hrEvidence: {
    title: "Justificantes de vuelta al sistema de RR. HH.",
    intro: {
      personio:
        "Las formaciones completadas vuelven a Personio: el certificado en PDF en el expediente de la persona, en la categoría de documentos que elija.",
      factorial:
        "Las formaciones completadas vuelven a Factorial: cada curso como formación externa con la fecha de finalización de la persona; con un autor elegido, también el certificado en sus documentos.",
      hibob:
        "Las formaciones completadas vuelven a Bob: una entrada por formación en la tabla personalizada que elija (créela antes en Bob, por ejemplo con curso, fecha de finalización y válido hasta).",
      odoo: "Las formaciones completadas vuelven a Odoo: una línea en el currículum del empleado (tipo Formación si existe) y el certificado como adjunto.",
      frappe:
        "Las formaciones completadas vuelven a Frappe HRMS: un comentario en la ficha del empleado y el certificado como adjunto privado.",
    },
    saved: "Guardado.",
    enabled: "Enviar las formaciones completadas de las personas del sistema de RR. HH.",
    pdf: "Incluir el certificado en PDF",
    mandatoryOnly: "Solo formaciones obligatorias",
    category: "Categoría de documentos en Personio",
    choose: "Elegir …",
    none: "No usar",
    table: "Tabla personalizada en Bob",
    columns: {
      course: "Columna del curso",
      completedAt: "Columna de la fecha de finalización",
      validUntil: "Columna de válido hasta",
      score: "Columna de la puntuación (%)",
    },
    author: "Autor de los certificados en Factorial (correo)",
    authorHint:
      "Factorial exige una persona como autora de los documentos subidos. Déjelo vacío para enviar las finalizaciones sin PDF.",
    sent: "{n} enviados",
    pending: "{n} en espera",
    failed: "{n} fallidos",
    since: "Formaciones completadas desde el {date}.",
    status: {
      pending: "En espera",
      sent: "Enviado",
      failed: "Fallido",
    },
    retry: "Reintentar",
  },
  outlook: {
    title: "Calendario de Outlook",
    intro:
      "Las sesiones en directo y las citas de mentoría reservadas van directamente al calendario de Outlook de las personas, y los cambios y las cancelaciones también se reflejan allí. Se usa la aplicación de Entra de su inicio de sesión de Microsoft. Las personas que no lo usan reciben la invitación por correo como antes.",
    needsMicrosoft:
      "Configure primero el inicio de sesión de Microsoft (Entra ID) en Inicio de sesión; Outlook usa su registro de aplicación.",
    step1:
      "En Microsoft Entra ID, abra el registro de aplicación → Permisos de API → Microsoft Graph → Permisos de aplicación → {permission} y conceda el consentimiento de administrador.",
    step2:
      "Recomendado: limite la aplicación a los buzones de quienes aprenden con una directiva de acceso de aplicaciones o RBAC para aplicaciones en Exchange Online.",
    step3: "Elija aquí el inicio de sesión, actívelo y envíese una prueba.",
    connection: "Inicio de sesión de Microsoft",
    enable: "Activar",
    saved: "Guardado.",
    ready: "Activo",
    problem: "Problema",
    lastUsed: "Última anotación el {date}.",
    notUsed: "Aún no se ha anotado nada.",
    test: "Probar con mi calendario",
    tested: "Outlook aceptó una entrada de prueba y se ha vuelto a quitar.",
    remove: "Desactivar",
    removeConfirm:
      "¿Dejar de anotar en Outlook? Las entradas existentes se quedan; los cambios posteriores salen como invitación por correo.",
  },
  msteams: {
    intro:
      "Academy como aplicación en Teams: cada persona ve sus formaciones obligatorias (y las de su equipo) en una pestaña, con sesión de Teams, y puede recibir avisos en su fuente de actividad. Usa la aplicación de Entra de su organización, la de su inicio de sesión de Microsoft.",
    needsMicrosoft:
      "Configure primero el inicio de sesión de Microsoft (Entra ID) en Inicio de sesión; la aplicación de Teams usa su registro de aplicación.",
    connection: "Inicio de sesión de Microsoft que se usará",
    connectionHint: "El registro de aplicación cuyo ID de cliente usa la aplicación de Teams.",
    activity: "Avisos en la fuente de actividad de Teams (requiere el permiso de Graph {permission})",
    saved: "Guardado.",
    ready: "Configurada",
    version: "Versión del paquete 1.0.{version}",
    moved:
      "La academia se ha trasladado a una nueva dirección. Descargue de nuevo el paquete y súbalo en el centro de administración de Teams como actualización (Administrar aplicaciones → la aplicación → Actualizar), para que Teams la siga abriendo.",
    revised:
      "El paquete de la aplicación tiene textos nuevos: el bot de conocimiento ahora indica que es un asistente de IA. Vuelva a descargar el paquete y súbalo al Centro de administración de Teams como actualización (Administrar aplicaciones → la aplicación → Actualizar).",
    step1:
      "En Microsoft Entra ID, abra este registro de aplicación → Exponer una API y establezca el URI de id. de aplicación en:",
    step2: "Añada el ámbito access_as_user (consentimiento de administradores y usuarios):",
    step3: "Añada Teams como aplicaciones cliente autorizadas de este ámbito:",
    step4:
      "En Permisos de API, añada Microsoft Graph → Permisos de aplicación → {permission} y conceda el consentimiento de administrador.",
    step5:
      "Descargue el paquete de la aplicación y súbalo en el centro de administración de Teams (Aplicaciones de Teams → Administrar aplicaciones → Cargar una aplicación nueva); después, póngalo a disposición de su personal. Tras cambios aquí, suba el paquete nuevo.",
    download: "Descargar el paquete",
    test: "Enviarme un aviso de prueba",
    tested: "Enviado. Mire su fuente de actividad de Teams.",
    bot: "Bot de conocimiento: las personas consultan los documentos de su organización en un chat personal con la aplicación",
    botHint:
      "Responde solo con lo que cada persona puede leer, con enlaces a las fuentes. Necesita las fuentes de conocimiento y el compañero de aprendizaje con IA; el chat también aparece en el compañero de aprendizaje del navegador.",
    botStep1:
      "En el portal de Azure, cree un Azure Bot (el plan F0 es gratuito): tipo Single Tenant, «Usar registro de aplicación existente» con el ID de cliente y el directorio de este registro.",
    botStep2: "En Configuración, ponga como punto de conexión de mensajería:",
    botStep3: "En Canales, añada Microsoft Teams. Después descargue el nuevo paquete y súbalo.",
    remove: "Quitar la aplicación de Teams",
    removeConfirm:
      "¿Quitar la aplicación de Teams? Las pestañas dejan de iniciar sesión y los avisos vuelven a llegar por correo.",
  },
  delivery: {
    title: "Notificaciones",
    default: "Cómo se enteran las personas de las formaciones",
    hint: "Cada persona puede elegir otra cosa en Mi cuenta. Si no hay ningún canal configurado, se usa el correo.",
    saved: "Guardado.",
  },
  slack: {
    intro:
      "Instale la app de Slack de la plataforma en su espacio de trabajo: las personas verán sus formaciones en la pestaña Inicio de la app y podrán elegir recibir recordatorios por mensaje directo. Las personas se identifican por su dirección de correo.",
    install: "Instalar en Slack",
    installed: "Instalada",
    installedNow: "Slack está instalado.",
    cancelled: "La instalación se canceló en Slack.",
    failed:
      "No se pudo instalar Slack. Inténtelo de nuevo o compruebe que este espacio de trabajo no lo usa ya otra organización.",
    defaultHint: "Cada persona puede elegir en Mi cuenta.",
    saved: "Guardado.",
    test: "Enviarme un mensaje de prueba",
    tested: "Enviado. Mire en Slack.",
    remove: "Quitar de Slack",
    removeConfirm:
      "¿Quitar la app de Slack? Su acceso se revoca al instante; los recordatorios vuelven a llegar por correo.",
  },
  hr: {
    identityPending:
      "Hay {count} actualizaciones pendientes del directorio de acceso. Se reintentarán automáticamente.",
    identityHint:
      "El sistema de RR. HH. puede gestionar opcionalmente los nombres y el correo. Cambiar el correo requiere un dominio verificado de la organización y cierra la sesión.",
    statusHint: "Un estado personalizado debe contener ACTIVE o INACTIVE.",
    mappingTitle: "Campos de origen",
    mappingHint:
      "Se usan los campos estándar salvo que seleccione un atributo personalizado. Cargue los identificadores disponibles tras conectar. Los valores vacíos de un atributo borran el campo; los atributos no disponibles detienen la ejecución.",
    loadFields: "Cargar atributos de origen",
    endDate: "Último día de empleo",
    managerMappingHint: "El atributo debe contener el ID de persona del responsable en {system}.",
    managerMappingHintGeneric:
      "El valor debe identificar al responsable de la misma forma que a las propias personas: mediante la dirección de correo electrónico o el número de personal, según se haya seleccionado en «Emparejar personas por».",
    attributeKind: "Referencia del atributo",
    notMapped: "Sin origen seleccionado",
    standardField: "Campo estándar",
    attributeId: "Identificador del atributo",
    globalId: "Identificador global",
    timeZone: "Zona horaria de la organización",
    timeZoneHint:
      "Las ejecuciones diarias y las fechas de empleo usan esta hora local; si se deja vacío, la zona horaria de su organización. Las ejecuciones perdidas se recuperan más tarde ese mismo día.",
    title: "Sistema de RR. HH.",
    intro:
      "Importe a su personal desde su sistema de RR. HH.: se añaden las nuevas incorporaciones; el puesto, el departamento, la ubicación, la fecha de alta y la persona responsable se mantienen sincronizados, y quienes se han ido se suspenden (nunca se borran). Cada ejecución aparece con lo que cambió.",
    connect: "Conectar sistema de RR. HH.",
    steps: {
      access: "Sistema y acceso",
      fields: "Campos y asignaciones",
      schedule: "Asignación de personas y horarios",
    },
    runsMore: "Mostrar más (más {count})",
    system: "Sistema de RR. HH.",
    hookDocsFor: "Documentación de webhooks de {system}",
    baseUrl: "Dirección de su instancia",
    baseUrlHint:
      "Con https y accesible desde Internet. Las instancias solo en su red interna se conectan mediante el conector local.",
    database: "Base de datos de Odoo",
    mappingHintFields: "Opcional: tomar un campo de su sistema de RR. HH. por su nombre técnico.",
    fieldName: "Nombre del campo",
    authorizeHint:
      "OrangeHRM solo da acceso tras la aprobación única de un administrador. Registre esta dirección de redirección en el cliente OAuth de OrangeHRM (Admin → Configuration → Register OAuth Client) y luego permita el acceso.",
    authorize: "Permitir acceso en OrangeHRM",
    authorized: "Acceso a OrangeHRM permitido. Cree ahora una vista previa.",
    authorizationFailed:
      "OrangeHRM no permitió el acceso. Revise el cliente y la dirección de redirección e inténtelo de nuevo.",
    webhookHintFrappe:
      "En Frappe, cree un webhook para el documento Employee (tras insertar, tras guardar) con esta dirección, active la seguridad e introduzca aquí su secreto. Los cambios inician entonces una sincronización.",
    howTo: {
      personio:
        "En Personio, cree credenciales de API en Configuración → Integraciones → Credenciales de API con acceso de lectura a personas, contratos, unidades organizativas y lugares de trabajo, e introdúzcalas aquí.",
      frappe:
        "En Frappe HRMS, abra el usuario que lee los empleados (permisos de lectura en Employee y Department), genere las claves en Configuración → Acceso API e introduzca aquí la clave y el secreto.",
      orangehrm:
        "En OrangeHRM 5, registre un cliente OAuth en Admin → Configuration → Register OAuth Client con la dirección de redirección que aparece al guardar, e introduzca aquí su ID y secreto.",
      odoo: "En Odoo, cree una clave API para un usuario con acceso de lectura a Empleados (Preferencias → Seguridad de la cuenta → Nueva clave API). Introduzca el usuario, la clave y la base de datos. Se admiten Odoo 18 y 19.",
      horilla:
        "En Horilla, use una cuenta que pueda ver a todos los empleados. Introduzca su usuario y contraseña; la plataforma inicia sesión mediante la API de Horilla.",
      file: "Un archivo de exportación, por ejemplo un informe de Workday o una exportación de DATEV, SAP o Excel, guardado como CSV donde la plataforma pueda obtenerlo según un calendario: por HTTPS o en un servidor SFTP. La primera fila nombra las columnas; el identificador es el correo o el número de personal, según «Asociar personas por». Fechas como 2025-03-31 o 31.03.2025.",
      datev:
        "Una exportación de datos maestros de DATEV Lohn und Gehalt o LODAS (Daten-Analyse-System, por ejemplo la evaluación «Stammdatenexport»), guardada como CSV con fila de encabezado donde la plataforma la recoge según el calendario: por HTTPS o en un servidor SFTP. Si DATEV solo funciona en su red o en su asesoría fiscal, use el conector local con los nombres de columna de DATEV. Se reconocen nombres de campo alemanes como Personalnummer, Vorname, Familienname, E-Mail, Tätigkeit, Abteilung, Betriebsstätte, Eintrittsdatum y Austrittsdatum; elija otras columnas abajo. Asocie a las personas por número de personal si la exportación no tiene dirección de correo para todos.",
      rest: "Cualquier sistema de RR. HH. con una API que liste personas en JSON. Descríbala: la dirección de la lista, el inicio de sesión, cómo se suceden las páginas y dónde están el identificador y cada campo en la entrada de una persona. La vista previa muestra luego lo que cambiaría una sincronización.",
      connector:
        "Para fuentes de RR. HH. que Internet no alcanza: un DATEV local, Active Directory o LDAP, una base de datos de RR. HH. Un conector se ejecuta en su red, lee la fuente con sus propias credenciales, que nunca salen de ella, y responde a la plataforma mediante una conexión saliente. Para ello no hace falta activar las fuentes de conocimiento.",
      factorial:
        "En Factorial, cree una clave API en Configuración → Claves API (acceso a toda la empresa) e introdúzcala aquí.",
      hibob:
        "En Bob, cree un usuario de servicio (Configuración → Integraciones → Service users) con acceso de lectura a los campos básicos, de trabajo y de ciclo de vida de los empleados, e introduzca aquí su ID y token.",
      workday:
        "En Workday, cree un Integration System User (ISU) con su propio grupo de seguridad y acceso Get a los datos de los trabajadores, organizaciones y ubicaciones. Cree un informe personalizado avanzado de todos los trabajadores, también los que se han ido, con estos alias de columna: Employee_ID, Email, First_Name, Last_Name, Business_Title, Department, Location, Hire_Date, Termination_Date, Active y Manager_ID (el Employee_ID del responsable). Actívelo como servicio web, compártalo con el ISU e introduzca aquí la dirección del informe (Acciones → Servicio web → Ver URL, JSON) con el nombre y la contraseña del ISU.",
      successfactors:
        "En SuccessFactors, cree un usuario técnico con permisos de lectura (Role-Based Permissions) sobre los usuarios y su información de puesto. Genere un par de claves, registre el certificado X.509 en Admin Center → Manage OAuth2 Client Applications e introduzca aquí el servidor API de su centro de datos, el Company ID, el ID del usuario técnico, la clave API del cliente y la clave privada. La plataforma firma su propia aserción SAML; no se usa la autenticación Basic, que SAP retira.",
    },
    credentials: {
      personio: {
        id: "ID de cliente",
        secret: "Secreto de cliente",
      },
      frappe: {
        id: "Clave API",
        secret: "Secreto API",
      },
      orangehrm: {
        id: "ID de cliente",
        secret: "Secreto de cliente",
      },
      odoo: {
        id: "Usuario",
        secret: "Clave API",
      },
      horilla: {
        id: "Usuario",
        secret: "Contraseña",
      },
      sftp: {
        id: "Usuario",
        secret: "Contraseña",
      },
      basic: {
        id: "Usuario",
        secret: "Contraseña",
      },
      bearer: {
        id: "Token",
        secret: "Token",
      },
      rest_header: {
        id: "Clave API",
        secret: "Clave API",
      },
      oauth2: {
        id: "ID de cliente",
        secret: "Secreto de cliente",
      },
      factorial: {
        id: "Clave API",
        secret: "Clave API",
      },
      hibob: {
        id: "ID del usuario de servicio",
        secret: "Token",
      },
      workday: {
        id: "Integration System User",
        secret: "Contraseña",
      },
      successfactors: {
        id: "Usuario técnico (ID)",
        secret: "Clave API del cliente OAuth",
      },
    },
    fileKind: "Archivo CSV (HTTPS o SFTP)",
    datevKind: "DATEV Lohn und Gehalt / LODAS (archivo de exportación)",
    workday: {
      reportUrl: "Dirección del informe (servicio web)",
      reportUrlHint:
        "La dirección JSON del informe personalizado en Workday, …/ccx/service/customreport2/…; https y accesible desde Internet.",
    },
    successfactors: {
      apiServer: "Servidor API",
      apiServerHint:
        "La dirección API de su centro de datos, como https://api55.sapsf.eu (vea la lista de servidores API de SAP).",
      companyId: "Company ID",
      privateKey: "Clave privada (PEM)",
      privateKeyHint: "La clave RSA sin cifrar cuyo certificado está registrado en el cliente OAuth.",
      privateKeyKeep: "Déjelo vacío para conservar la clave guardada.",
    },
    mappingHintColumns:
      "Las columnas se leen por su nombre estándar (vea el archivo de ejemplo); elija aquí otra columna para un campo.",
    columnName: "Columna",
    file: {
      transport: "Obtenido por",
      encoding: "Codificación",
      delimiter: "Separador",
      auto: "Detectar",
      tab: "Tabulador",
      url: "Dirección del archivo",
      auth: "Inicio de sesión",
      authNone: "Ninguno",
      authBasic: "Usuario y contraseña",
      authBearer: "Token",
      host: "Servidor SFTP",
      port: "Puerto",
      path: "Ruta del archivo",
      trusted: "Clave de host de confianza: {fingerprint}",
      sample: "Descargar archivo de ejemplo",
      hostUnknown:
        "El servidor SFTP muestra esta clave de host. Compárela con la que le indique el administrador del servidor y luego confíe en ella.",
      hostChanged:
        "La clave de host del servidor SFTP ha cambiado. Puede que el servidor se haya sustituido o que alguien esté en medio. Confíe en la nueva clave solo cuando su administrador la confirme.",
      trustKey: "Confiar en esta clave y guardar",
      privateKey: "Clave privada (en lugar de contraseña)",
      privateKeyHint: "OpenSSH o PEM. Si tiene frase de contraseña, introdúzcala como contraseña.",
    },
    restKind: "Otra API de RR. HH. (REST, JSON)",
    mappingHintPaths:
      "Dónde está cada campo en la entrada de una persona, como ruta tipo work.email; «Cargar campos» lista las rutas de la primera persona.",
    jsonPath: "Ruta JSON",
    rest: {
      url: "Dirección de la lista de personas",
      urlHint: "Con los parámetros fijos que necesite. Con https y accesible desde Internet.",
      auth: "Inicio de sesión",
      auths: {
        none: "Ninguno",
        header: "Clave API en una cabecera",
        bearer: "Token Bearer",
        basic: "Usuario y contraseña",
        oauth2: "OAuth 2.0 Client Credentials",
      },
      headerName: "Nombre de la cabecera",
      tokenUrl: "Dirección del token",
      scope: "Scope (opcional)",
      itemsPath: "Ruta de la lista en la respuesta",
      itemsPathHint: "Vacío si la respuesta ya es la lista.",
      idPath: "Ruta del identificador de la persona",
      pagination: "Páginas",
      modes: {
        none: "Todo en una respuesta",
        page: "Número de página",
        offset: "Desplazamiento",
        cursor: "Cursor",
        next_url: "Dirección de la página siguiente",
      },
      param: "Parámetro",
      cursorPath: "Ruta del siguiente cursor",
      nextPath: "Ruta de la dirección de la página siguiente",
      size: "Tamaño de página",
      sizeHint: "Nombre del parámetro (opcional) y cantidad por página.",
      sizeParam: "Parámetro",
      start: "Primera página",
    },
    connectorKind: "Conector local (detrás de su cortafuegos)",
    connector: {
      type: "Conector",
      typeHint:
        "academy.people-ldap para Active Directory o LDAP, academy.people-csv para un archivo de exportación en un servidor local, o el identificador de su propio conector.",
      create: "Crear conector",
      defaultName: "Conector de RR. HH.",
      made: "Conector {type}",
      online: "Conectado",
      offline: "No conectado",
      tokenOnce:
        "Copie estos valores ahora; el token solo se muestra una vez. Configúrelos donde se ejecuta el conector.",
      start:
        "Después inicie el conector (vea «Conectores de RR. HH. locales» en la documentación) y pulse «Guardar y comprobar».",
    },
    webhookHintFactorial:
      "En Factorial, suscriba un webhook a altas, cambios y bajas de empleados con esta dirección y un challenge de su elección (al menos 16 caracteres), e introduzca aquí el mismo challenge. Los cambios inician entonces una sincronización.",
    webhookHintHibob:
      "En Bob, añada un webhook (v2) para los eventos de empleados (created, updated, joined, left) con esta dirección e introduzca aquí su secreto. Bob firma cada llamada; los cambios inician entonces una sincronización.",
    clientId: "ID de cliente",
    clientSecret: "Secreto de cliente",
    keepSecret: "Déjelo vacío para conservar {hint}.",
    ownedFields: "Campos que lleva el sistema de RR. HH.",
    ownedFieldsHint: "Ya no se pueden cambiar aquí a mano, por CSV, SCIM ni Entra.",
    fields: {
      firstName: "Nombre",
      lastName: "Apellidos",
      email: "Correo electrónico",
      status: "Estado laboral",
      jobTitle: "Puesto",
      department: "Departamento",
      location: "Ubicación",
      employeeNumber: "Número de empleado",
      entryDate: "Fecha de alta",
      managerId: "Responsable",
    },
    matchBy: "Encontrar personas por",
    matchEmail: "Correo electrónico",
    matchNumber: "Número de empleado",
    teamsFrom: "Equipos a partir de",
    noTeams: "Sin equipos",
    syncHour: "Ejecución diaria a las",
    createPeople: "Añadir nuevas incorporaciones (solo direcciones de sus dominios verificados)",
    deactivate: "Suspender a quienes se fueron o faltan en el sistema de RR. HH. en dos ejecuciones",
    enabled: "Ejecutar a diario",
    saveAndCheck: "Guardar y comprobar",
    saved: "Guardado y comprobado.",
    running: "A diario",
    notConfirmed: "Aún sin confirmar",
    off: "Desactivado",
    lastSuccess: "última ejecución {when}",
    confirmHint:
      "Revise primero la vista previa. La primera ejecución confirma la conexión; después se ejecuta a diario.",
    preview: "Vista previa",
    runNow: "Ejecutar ahora",
    confirmAndRun: "Confirmar y ejecutar",
    confirmRun:
      "¿Aplicar ahora los cambios de la vista previa? Las personas se añaden, cambian y suspenden como se indica.",
    settings: "Ajustes",
    webhook: "Dirección de webhook",
    webhookHint:
      "Cree en Personio un webhook con esta dirección para cambios de personas y empleo. Cree allí su secreto de firma e introdúzcalo aquí junto con el ID de la empresa. Los cambios esperan hasta que la conexión de RR. HH. esté activada y confirmada.",
    suppressed: "Se han excluido de esta sincronización {count} identidades eliminadas.",
    hookCompany: "ID de empresa de Personio",
    hookSecret: "Secreto de firma",
    hookRotationHint:
      "El secreto no vuelve a mostrarse. Al renovarlo, actualice ambos sistemas a la vez; el anterior se acepta durante siete días.",
    hookConfigured: "Envío firmado configurado",
    hookNotConfigured: "Firma sin configurar",
    hookPending: "Cambios pendientes de sincronización",
    hookReceived: "última recepción {when}",
    hookRemove: "Desactivar webhook",
    hookSetupRequired:
      "Configure el envío firmado de Personio para recuperar las actualizaciones inmediatas. La sincronización diaria continúa.",
    disconnect: "Desconectar",
    disconnectConfirm:
      "¿Desconectar el sistema de RR. HH.? Las personas y sus datos se quedan; ya no se sincroniza nada.",
    failed: "La ejecución ha fallado.",
    nothingToDo: "Sin cambios.",
    counts: "{people} personas · {create} nuevas · {update} cambiadas · {deactivate} suspendidas · {error} errores",
    modes: {
      preview: "Vista previa",
      apply: "Ejecución",
    },
    triggers: {
      schedule: "diaria",
      manual: "manual",
      webhook: "webhook",
    },
    actions: {
      create: "Nueva",
      update: "Cambiada",
      deactivate: "Suspendida",
      reactivate: "Reactivada",
      unchanged: "Sin cambios",
      skip: "Omitida",
      error: "Error",
    },
    messages: {
      hr_identity_scope: "La persona necesita una cuenta interna de esta organización.",
      user_exists: "Otra cuenta de la organización ya utiliza este correo.",
      left: "(se fue)",
      not_here: "(no está aquí; la opción de añadir está desactivada)",
      no_email: "(sin correo electrónico)",
      employee_number_missing: "(falta el número de empleado)",
      employee_number_ambiguous: "(el número coincide con varias personas)",
      domain_not_proven: "(dominio no verificado)",
      manager_not_found: "(responsable no encontrado)",
      missing: "(falta en el sistema de RR. HH.)",
      too_few_people: "(el sistema de RR. HH. devolvió muy pocas personas; no se suspendió a nadie)",
      invalid_manager: "(responsable no válido)",
      manager_cycle: "(la línea jerárquica sería circular)",
    },
  },
} satisfies Widen<typeof en>;
