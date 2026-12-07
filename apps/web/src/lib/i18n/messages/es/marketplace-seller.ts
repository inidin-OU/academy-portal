// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/marketplace-seller";
import type { Widen } from "../../types";

export default {
  title: "Datos del vendedor",
  complete: "completos",
  incomplete: "incompletos",
  about:
    "Lo que la plataforma necesita de su organización para liquidaciones, pagos y su informe anual sobre vendedores. El número fiscal y el IBAN se guardan cifrados y solo se muestran sus últimos caracteres.",
  missing: "Para los pagos aún falta: {fields}. Los pagos esperan hasta que esté completo.",
  fields: {
    legal_name: "razón social",
    address: "dirección",
    country: "país",
    tax_number: "número fiscal",
    vat_number: "número de IVA",
    registration_number: "número de registro",
    iban: "IBAN",
  },
  labels: {
    legalName: "Razón social",
    addressLine1: "Dirección",
    addressLine2: "Dirección (segunda línea)",
    postalCode: "Código postal",
    city: "Ciudad",
    country: "País (dos letras, p. ej. EE)",
    vatNumber: "Número de IVA",
    registrationNumber: "Número de registro",
    taxNumber: "Número fiscal",
    iban: "IBAN",
    vatNote: "Su situación de IVA, para las liquidaciones",
  },
  stored: "Guardado: {hint}. Escriba uno nuevo para sustituirlo.",
  vatNoteHint: "Con sus propias palabras, p. ej. si cobra IVA y según qué norma. Aparece en las liquidaciones.",
  save: "Guardar datos del vendedor",
  edit: "Editar datos del vendedor",
  saved: "Datos del vendedor guardados.",
  selfBillingTitle: "Autofacturación",
  selfBillingAbout:
    "La plataforma factura ella misma la parte de su organización: usted recibe una liquidación en lugar de emitir una factura. Para ello hace falta su consentimiento; su forma la fija la ley que le es aplicable.",
  agree: "Aceptamos la autofacturación",
  agreed: "Consentimiento guardado.",
  agreedBy: "Aceptado por {name} el {date}",
  withdraw: "Retirar el consentimiento",
  withdrawn: "Consentimiento retirado.",
  chargesVat: "Cobramos IVA en nuestras ventas",
  chargesVatHint:
    "Desactivado: las facturas que Academy emite en su nombre no llevan IVA; explique el motivo en su situación de IVA, más abajo.",
} satisfies Widen<typeof en>;
