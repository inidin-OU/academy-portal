// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/klarna";
import type { Widen } from "../../types";

export default {
  onPage: "También puede pagar con Klarna en la página de pago.",
  choose: "O pague con Klarna",
  hint: "Klarna necesita su nombre y su dirección de facturación. Los transmitimos al proveedor de pagos para este pago y no los guardamos.",
  givenName: "Nombre",
  familyName: "Apellidos",
  street: "Calle y número",
  street2: "Segunda línea de dirección",
  postalCode: "Código postal",
  city: "Ciudad",
  country: "País (2 letras, p. ej., DE)",
  pay: "Realizar pedido con obligación de pago (con Klarna)",
  cancel: "Cancelar",
} satisfies Widen<typeof en>;
