// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/maintenance";
import type { Widen } from "../../types";

export default {
  title: "Se está realizando el mantenimiento de la Academy",
  body: "Estamos trabajando en la Academy. No es posible iniciar sesión hasta que hayamos terminado; se ha cerrado la sesión de todos los usuarios al comenzar el mantenimiento.",
  until: "Previsto hasta {time}.",
  overrun:
    "El mantenimiento está tardando más de lo previsto. Estamos trabajando en ello y reabriremos la Academy tan pronto como todo funcione correctamente.",
  checking: "Esta página comprueba cada minuto si la Academy está disponible de nuevo.",
  back: "La Academy vuelve a estar disponible.",
  signIn: "Iniciar sesión",
  noteLabel: "El equipo de Academy",
  banner:
    "Mantenimiento programado: desde {from} hasta aproximadamente {until}, la Academy no estará disponible y se cerrará la sesión de todos los usuarios cuando comience.",
  hide: "Ocultar",
  warning:
    "El mantenimiento comenzará en {minutes} minutos, a las {time}. Guarda tu trabajo: lo que no se guarde se perderá. Las nuevas ediciones de cursos, las sesiones de laboratorio y las sesiones en directo empezarán después del mantenimiento.",
  understood: "Entendido",
  dialog:
    "En 15 minutos, a las {time}, empezará el mantenimiento y se cerrará su sesión. Guarde su trabajo ahora o cierre la sesión.",
  signOutNow: "Cerrar sesión ahora",
  countdown: "El mantenimiento comenzará en {left}: se le cerrará la sesión. Guarde su trabajo ahora.",
} satisfies Widen<typeof en>;
