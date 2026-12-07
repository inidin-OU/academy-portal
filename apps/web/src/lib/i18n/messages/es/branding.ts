// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/branding";
import type { Widen } from "../../types";

export default {
  txt: "TXT",
  cname: "CNAME",
  title: "Diseño del portal",
  hint: "Muestre el logotipo y los colores de su organización a todos los miembros mientras trabajan en el portal y en los correos electrónicos.",
  stateOn: "Activado: las personas de su organización ven este diseño.",
  stateOff: "Desactivado: el portal muestra el diseño de la plataforma.",
  enabled: "Utilizar este diseño para nuestra organización",
  enabledHint:
    "Los cambios se aplican para todos los usuarios de la organización una vez guardados. Al iniciar sesión, las áreas propias de la plataforma y los avisos legales del pie de página conservan el diseño del operador.",
  name: "Nombre del portal",
  logoTitle: "Logotipo en el portal",
  logoHint:
    "Se muestra en la parte superior del menú en lugar del logotipo de la plataforma. Es mejor usar un logotipo ancho; formatos JPEG, PNG o WebP de hasta 2 MB.",
  logoSource: {
    own: "Se está utilizando el logotipo propio del portal.",
    page: "Se está utilizando el logotipo de su página pública. Suba uno aquí para mostrar uno diferente en el portal.",
    none: "Si aún no tienes logotipo, se mostrará el de la plataforma.",
  },
  logoUpload: "Subir logotipo",
  logoReplace: "Sustituir logotipo",
  logoRemove: "Eliminar logotipo del portal",
  logoUploading: "Cargando…",
  logoSaved: "Logotipo guardado.",
  logoRemoved: "Logotipo del portal eliminado.",
  colours: "Colores",
  coloursHint:
    "Si dejas el color de la plataforma, esa zona mantendrá su aspecto original. Los colores del texto se calculan a partir de los tuyos para garantizar la legibilidad.",
  color: "Color principal",
  colorHint: "Botones, enlaces y encabezados. Se requiere un contraste mínimo de 4,5:1 con respecto al blanco.",
  accent: "Color de acento",
  accentHint:
    "Se aplica a progreso, elementos destacados y marcas identificativas, sustituyendo al turquesa de la plataforma. Los tonos más oscuros para el texto se derivan de este.",
  nav: "Color del menú",
  navHint: "Fondo del menú. El texto será claro u oscuro para que contraste.",
  header: "Color del encabezado",
  headerHint: "Fondo de la barra superior con el buscador y la cuenta.",
  hex: "Valor hexadecimal",
  platformColour: "Utilizar los colores de la plataforma",
  usesPlatform: "Colores de la plataforma",
  resetColours: "Restablecer todos los colores a los de la plataforma",
  primaryInvalid:
    "Elige un color más oscuro: debe tener una relación de contraste de al menos 4,5:1 con respecto al blanco.",
  surfaceInvalid: "El texto no se leerá con suficiente claridad sobre este color. Elija uno más claro o más oscuro.",
  hexInvalid: "Introduzca un color en formato # seguido de seis dígitos hexadecimales, por ejemplo, #1a3865.",
  welcome: "Texto de bienvenida",
  emailFooter: "Pie de los correos",
  mailHint:
    "Se aplica a invitaciones, enlaces de acceso de esta organización, recordatorios de formación y correos de eventos. El remitente y los avisos legales de la plataforma permanecen visibles.",
  preview: "Vista previa",
  previewItems: {
    home: "Resumen",
    learning: "Mi aprendizaje",
    calendar: "Calendario",
  },
  previewHeading: "Me alegro de volver a verle",
  previewProgress: "Progreso del curso",
  previewLink: "Todos los cursos",
  exampleAction: "Abrir curso",
  saved: "Guardado.",
  domainTitle: "Dominio propio",
  domainHint:
    "Conecte un nombre de host que controle. El inicio de sesión se realiza en el acceso central seguro, que después le devuelve a este portal.",
  dnsInstructions: "Cree estos registros DNS y verifique después la propiedad.",
  dnsHint:
    "Use un subdominio sin proxy/CDN o registros A/AAAA que apunten al servidor del portal. Conserve el registro TXT. HTTPS se configura automáticamente; las comprobaciones se realizan cada dos minutos. Si la configuración falla, se reintenta tras una hora o tras una nueva verificación.",
  hostname: "Nombre de host",
  addDomain: "Añadir dominio",
  setDomain: "Configurar dominio",
  domainNone: "No se ha configurado ningún dominio propio. Su portal se aloja en la dirección Academy.",
  removeConfirm:
    "¿Desea eliminar el dominio {host}? En ese caso, solo se podrá acceder a su portal a través de la dirección de la Academy.",
  verify: "Verificar DNS y activar",
  refresh: "Actualizar estado",
  remove: "Eliminar dominio",
  open: "Abrir portal",
  lastCheck: "Última comprobación",
  retryLogin: "Volver a iniciar sesión",
  loginFailed: "No se pudo iniciar el acceso. Permita el almacenamiento del navegador e inténtelo otra vez.",
  states: {
    pending: "Pendiente de prueba DNS",
    verified: "Preparando HTTPS",
    ready: "Activo",
    error: "Requiere atención",
    paused: "Pausado",
  },
  checkErrors: {
    dns: "Falta la prueba DNS o no se pudo comprobar.",
    target: "El dominio debe apuntar únicamente a las IP públicas de este servidor.",
    claimed: "Otra organización ya ha verificado este dominio.",
    https: "No se pudo confirmar HTTPS o la respuesta del portal. Revise el DNS y la emisión de certificados.",
  },
} satisfies Widen<typeof en>;
