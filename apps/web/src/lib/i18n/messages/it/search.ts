// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/search";
import type { Widen } from "../../types";

export default {
  title: "Cerca",
  subtitle: "Trovi il momento in cui si parla di un argomento in qualsiasi video a cui ha accesso.",
  placeholder: "Cerca in lezioni e video…",
  label: "Cerca in lezioni e video",
  start: "Scriva almeno due lettere per iniziare la ricerca.",
  noResults: "Nessun risultato per «{query}». Provi con un’altra parola o controlli l’ortografia.",
  playFrom: "Riproduci da {time}",
} satisfies Widen<typeof en>;
