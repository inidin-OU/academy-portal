// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/logistics";
import type { Widen } from "../../types";

export default {
  truncated: "La vista está limitada a 1.000 reservas. Elija un período más corto.",
  enable: "Activar lista de espera",
  queueHint:
    "Las plazas se asignan por orden de la lista de espera. Los eventos gratuitos le inscriben automáticamente en todas las fechas restantes de la serie. Los eventos de pago envían una oferta de reserva con plazo limitado.",
  queueHintInternal:
    "Las plazas se asignan por orden de la lista de espera. Se le inscribe automáticamente en todas las fechas restantes de la serie.",
  resources: "Salas y equipamiento",
  resourceHint:
    "Cada sala o equipo se reserva en exclusiva. Elija como máximo una sala y limite la asistencia a su capacidad. También se comprueban los solapamientos de los formadores en estos eventos.",
  calendar: "Calendario de reservas",
  waitlist: "Lista de espera",
  position: "Posición {count}",
  offerUntil: "Oferta de reserva válida hasta {when}",
  paidHint:
    "No se realiza ningún cobro automático. El pago solo empieza al reservar expresamente. Los pagos ya iniciados mantienen su reserva hasta la respuesta del proveedor.",
  myQueue: "Mis listas de espera",
  leave: "Liberar plaza en espera",
  join: "Unirse a la lista de espera",
  refresh: "Actualizar",
  empty: "No hay inscripciones en espera.",
  remove: "Quitar de la lista de espera",
  pay: "Reservar por {price}",
  open: "Abrir evento",
  room: "Sala",
  equipment: "Equipamiento",
  saved: "Guardado.",
  from: "Desde la fecha",
  days: "Días",
  noBookings: "Sin reservas en este período.",
  inventory: "Inventario de recursos",
  noResources: "Aún no hay recursos.",
  capacityValue: "Capacidad: {count}",
  inactive: "Inactivo",
  edit: "Editar",
  editResource: "Editar recurso",
  newResource: "Crear recurso",
  name: "Nombre",
  kind: "Tipo",
  location: "Ubicación",
  capacity: "Capacidad (opcional)",
  active: "Activo",
  save: "Guardar",
  reset: "Restablecer",
  states: {
    waiting: "En lista de espera",
    offered: "Plaza apartada pendiente de reserva",
    promoted: "Inscrito",
    cancelled: "Plaza liberada",
    expired: "Oferta de reserva caducada",
  },
} satisfies Widen<typeof en>;
