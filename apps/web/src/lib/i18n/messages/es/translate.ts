// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/translate";
import type { Widen } from "../../types";

export default {
  pageSubtitle: "Traduzca textos y documentos a otros idiomas con DeepL.",
  title: "Traducir con DeepL",
  tabs: {
    text: "Texto",
    documents: "Documentos",
  },
  intro: "Pegue o escriba un texto y obténgalo en otro idioma. Se usan los caracteres de DeepL de su organización.",
  usage: "{used} de {limit} caracteres usados en este periodo",
  source: "De",
  detect: "Detectar idioma",
  target: "A",
  formality: "Tratamiento",
  text: "Texto",
  result: "Traducción",
  resultDetected: "Traducción (desde {language})",
  go: "Traducir",
  busy: "Traduciendo…",
  markdown: "Conservar Markdown (código, enlaces)",
  count: "{count, plural, one {# carácter} other {# caracteres}}",
  notConnectedTitle: "DeepL aún no está conectado",
  notConnected: "Su organización aún no ha conectado DeepL.",
  connect: "Conectar DeepL",
  askAdmin: "Pida a un administrador que conecte DeepL en Gestionar → Integraciones → IA.",
  formalities: {
    default: "Predeterminado",
    more: "Formal (usted)",
    less: "Informal (tú)",
  },
  lesson: {
    open: "Traducir…",
    title: "Traducir esta lección con DeepL",
    mode: "Resultado",
    copy: "Como nueva lección al final del módulo",
    replace: "Sustituir el texto de esta lección",
    hint: "Se traducen textos, preguntas, opciones y explicaciones. El código, las pruebas y las respuestas correctas no cambian.",
    replaceConfirm:
      "¿Sustituir el texto de esta lección por la traducción? Se perderán los cambios no guardados de este formulario.",
  },
  captions: {
    title: "Subtítulos en otros idiomas (DeepL)",
    noTranscript: "Esta grabación aún no tiene transcripción. Añada subtítulos o espere a que se procese.",
    remove: "Quitar subtítulos en {language}",
    hint: "La transcripción se traduce línea a línea y conserva sus tiempos. Los estudiantes eligen el idioma en el reproductor; aparece preseleccionado para quienes usan Academy en ese idioma.",
    go: "Traducir subtítulos",
    again: "Traducir de nuevo",
    close: "Cerrar",
  },
  course: {
    title: "Traducir el curso",
    intro:
      "Crea una copia de este curso en otro idioma como nuevo borrador: título, descripción, módulos, textos de las lecciones, preguntas de los cuestionarios y explicaciones. Los vídeos se copian con subtítulos en el nuevo idioma; las presentaciones se reutilizan tal cual. Después, usted revisa y publica la copia.",
    go: "Copiar a {language}",
    confirm: "¿Copiar todo el curso a este idioma con DeepL? Se consumen caracteres de DeepL de su organización.",
    open: "Abrir la copia",
    statuses: {
      queued: "En espera",
      running: "En traducción",
      done: "Listo",
      failed: "Error",
    },
  },
  documents: {
    title: "Traducir documentos",
    intro:
      "DeepL traduce archivos PDF, Word, PowerPoint, Excel, de texto y HTML de hasta 30 MB conservando su diseño. Los PDF traducidos se pueden guardar como presentación.",
    choose: "Elegir un archivo…",
    unsupported: "DeepL traduce archivos PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), de texto y HTML.",
    tooLarge: "Los documentos pueden tener como máximo 30 MB.",
    remaining: "Quedan unos {seconds} s",
    billed: "{count} caracteres",
    download: "Descargar",
    asPresentation: "Guardar como presentación",
    presentationSaved: "Guardado como la presentación «{title}».",
    delete: "Eliminar",
    deleteConfirm:
      "¿Desea eliminar «{name}»? Puede recuperar el documento de la papelera de reciclaje durante 30 días; los administradores, durante 60.",
    statuses: {
      translating: "En traducción",
      done: "Listo",
      failed: "Error",
    },
  },
} satisfies Widen<typeof en>;
