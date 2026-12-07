// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/maintenance";
import type { Widen } from "../../types";

export default {
  title: "Academy'is toimuvad hooldustööd",
  body: "Töötame praegu Academy kallal. Sisselogimine ei ole võimalik enne, kui oleme töö lõpetanud; hooldustööde alguses logiti kõik kasutajad välja.",
  until: "Kavandatud lõpema kell {time}.",
  overrun:
    "Hooldustööd võtavad rohkem aega kui planeeritud. Töötame selle kallal ja avame Academy uuesti niipea, kui kõik toimib.",
  checking: "See leht kontrollib iga minuti järel, kas Academy on uuesti saadaval.",
  back: "Academy on jälle kättesaadav.",
  signIn: "Logige sisse",
  noteLabel: "Academy meeskonnalt",
  banner:
    "Planeeritud hooldustööd: alates {from} kuni umbes {until} ei ole Academy kättesaadav ning hooldustööde alguses logitakse kõik kasutajad välja.",
  hide: "Peida",
  warning:
    "Hooldustööd algavad {minutes} minuti pärast, kell {time}. Palun salvestage oma töö: kõik, mis sel hetkel pole salvestatud, läheb kaduma. Uued kursused, laboratoorsed sessioonid ja otseülekanded algavad pärast hooldustööde lõppu.",
  understood: "Mõistan",
  dialog:
    "15 minuti pärast, kell {time} algab hooldustöö ja teid logitakse välja. Kõik, mis sel hetkel pole salvestatud, läheb kaduma. Salvesta oma töö kohe või logi kohe välja.",
  signOutNow: "Logige välja kohe",
  countdown: "Hooldustööd algavad {left} minuti pärast: teid logitakse välja. Salvesta oma töö kohe.",
} satisfies Widen<typeof en>;
