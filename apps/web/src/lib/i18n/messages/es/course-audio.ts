// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/course-audio";
import type { Widen } from "../../types";

export default {
  title: "Escuchar",
  meta: "{count} episodios, también sin pantalla",
  aiVoices: "Voces de IA",
  style: "Versión",
  styles: {
    narrated: "Versión de audio",
    dialog: "Conversación a dos voces",
    read: "Lectura en voz alta",
  },
  readInstead:
    "Esta lección se lee tal cual: su guion de audio no ha superado la comprobación de que solo dice lo que dice la lección.",
  questions: "Repaso: ¿sí o no?",
  yes: "Sí",
  no: "No",
  right: "Correcto.",
  notQuite: "No del todo: vuelve a escuchar.",
  transcript: "Transcripción",
  heard: "escuchado",
  hint: "La reproducción continúa con la pantalla bloqueada; los auriculares y la pantalla de bloqueo permiten iniciar, pausar y saltar. En la aplicación de aprendizaje también se reproduce sin conexión. Una vez escuchada hasta el final, la lección se considera completada.",
  download: "Descargar todos los episodios (ZIP)",
  switchTitle: "Versión de audio para alumnos",
  switchHint: "Creada con la IA de tu organización, para todos en el curso",
  make: "Crear",
  status: {
    ordered: "en creación",
    ready: "lista",
    failed: "fallida",
  },
} satisfies Widen<typeof en>;
