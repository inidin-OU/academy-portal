// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/ownProviders";
import type { Widen } from "../../types";

export default {
  title: "Proveedor para su propia cuenta",
  hint: "Los nuevos pagos se realizarán a través de este proveedor. Los paquetes de cursos y las suscripciones requieren Stripe o Mollie; el pago contra factura requiere Stripe.",
  saved: "Proveedor guardado.",
  choose: "Elija un proveedor",
  providers: {
    stripe: "Stripe",
    mollie: "Mollie",
    viva: "Viva",
    adyen: "Adyen",
  },
  tax: {
    title: "Tipos impositivos para sus facturas",
    about:
      "Academy emite las facturas de sus ventas en su nombre. A ellas se aplican estos tipos, según el país del comprador y el tipo de venta; * indica cualquier otro caso. Los precios son brutos: el impuesto es la parte del precio que corresponde al tipo. Sin tipos propios, se aplican los de la plataforma.",
    none: "No tiene tipos propios: se aplican los de la plataforma.",
    country: "País",
    kind: "Tipo",
    kinds: {
      any: "Cualquiera",
      course: "Cursos",
      live: "Sesiones en directo",
      mentoring: "Tutorías",
    },
    rate: "Tipo (%)",
    note: "Nota en la factura",
    add: "Añadir un tipo impositivo",
    remove: "Eliminar",
    save: "Guardar tasas",
    saved: "Tipos impositivos guardados.",
  },
} satisfies Widen<typeof en>;
