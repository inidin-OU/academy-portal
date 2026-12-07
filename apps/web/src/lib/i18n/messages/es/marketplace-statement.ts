// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/marketplace-statement";
import type { Widen } from "../../types";

export default {
  title: "Liquidación del marketplace",
  sellsThrough: "vende a través del marketplace",
  terms: {
    agency: "Su organización es el vendedor; la plataforma intermedia la venta.",
    resale: "La plataforma vende en su propio nombre y paga a su organización la parte que le corresponde.",
    commission:
      "Comisión: {percent} % del precio neto más {fixed} por venta. Una parte se puede pagar {days} días después del pago; en sesiones en directo, no antes de la sesión.",
  },
  balance: {
    held: "Retenido",
    available: "Disponible",
    total: "Total adeudado",
  },
  payoutsLater: "Los pagos de las partes disponibles se hacen como los ha configurado la plataforma.",
  noEntries: "Todavía no hay ventas a través del marketplace.",
  kinds: {
    opening: "Saldo inicial",
    sale: "Venta",
    refund: "Reembolso",
    dispute: "Disputa",
    dispute_won: "Disputa ganada",
    adjustment: "Ajuste",
    payout: "Pago",
  },
  cols: {
    date: "Fecha",
    item: "Qué",
    gross: "Bruto",
    tax: "Impuesto",
    commission: "Comisión",
    share: "Parte",
    available: "Disponible desde",
  },
  sellerMissing: "Faltan datos del vendedor: {fields}.",
  selfBillingMissing: "La autofacturación aún no se ha aceptado.",
  negative:
    "El saldo del marketplace de su organización está {amount} por debajo de cero (un reembolso o una disputa tras un pago). Se compensa con sus próximos pagos; si no lo cubren dentro del plazo de reclamación de la plataforma, la plataforma lo reclama.",
  commissionTitle: "Facturas de comisión",
  commissionInvoice: "Factura {number}",
  commissionIssue: "Emitir la factura",
  commissionCredit: "Factura rectificativa {number}",
  commissionIssueCredit: "Emitir la factura rectificativa",
  commissionRunning: "mes en curso",
  commissionFrom: "se puede emitir a partir del {day}",
  commissionCorrection: "Factura rectificativa {number} de {corrects}",
  commissionCorrectionPending: "Rectificación de {corrects}: se emite en un plazo de seis horas",
  report: {
    title: "Informe anual de vendedores",
    year: "Año",
    quarter: "Trimestre",
    consideration: "Pagado o abonado",
    activities: "Ventas",
    csv: "CSV",
    none: "No hay ventas en el marketplace este año.",
    noteOrganisation:
      "Este es el informe de la plataforma sobre las ventas de su organización en el marketplace. Las plataformas de la UE pueden tener que enviarlo a su autoridad fiscal; consulte sus propias obligaciones con su asesor fiscal.",
  },
} satisfies Widen<typeof en>;
