/** The mail texts in et, part 2 of 2 (the parts in the order the language lists them). */
import type { Lang } from "./types.js";

/** Estonian subjects, messages and action labels for training, plan administration and account events. */
export const ET_2 = {
  training_assigned: {
    subject: (v) => `Kohustuslik koolitus: ${v.topic ?? ""}, tähtaeg ${v.when ?? ""}`,
    intro: (v) => `${v.organisation} nõuab, et läbiksite koolituse „${v.topic ?? ""}“. Tähtaeg: ${v.when ?? ""}.`,
    button: "Alusta koolitust",
    expiry: "Tuletame teile enne tähtaega meelde.",
    ignore: "Saate selle, sest kuulute oma organisatsiooni meeskonda, mille jaoks see koolitus on kohustuslik.",
  },
  training_suggested: {
    subject: (v) => `Soovitatud koolitus: ${v.topic ?? ""}`,
    intro: (v) => `${v.organisation} soovitab teile koolitust „${v.topic ?? ""}“. See on vabatahtlik.`,
    button: "Ava koolitus",
    expiry: "Vabatahtlike koolituste kohta meeldetuletusi ei saadeta.",
    ignore: "Saate selle, sest kuulute oma organisatsiooni meeskonda.",
  },
  training_due: {
    subject: (v) => `Meeldetuletus: ${v.topic ?? ""}, tähtaeg ${v.when ?? ""}`,
    intro: (v) =>
      `Teie kohustusliku koolituse „${v.topic ?? ""}“ tähtaeg organisatsioonis ${v.organisation} on ${v.when ?? ""}. Palun läbige see õigeaegselt.`,
    button: "Jätka koolitust",
    expiry: "Kui olete kursuse läbinud, meeldetuletused lõpevad.",
    ignore: "Saate selle, sest see koolitus on teie organisatsioonis kohustuslik.",
  },
  training_overdue: {
    subject: (v) => `Tähtaeg ületatud: ${v.topic ?? ""}`,
    intro: (v) =>
      `Teie kohustusliku koolituse „${v.topic ?? ""}“ tähtaeg organisatsioonis ${v.organisation} oli ${v.when ?? ""}. Palun läbige see võimalikult kiiresti.`,
    button: "Vii koolitus lõpule",
    expiry: "Seda meeldetuletust saate kord nädalas, kuni koolitus on läbitud.",
    ignore: "Saate selle, sest see koolitus on teie organisatsioonis kohustuslik.",
  },
  compliance_digest: {
    subject: (v) => `${v.organisation}: tähtaja ületanud kohustuslikke koolitusi: ${v.topic ?? "0"}`,
    intro: (v) =>
      `Organisatsioonis ${v.organisation} on tähtaja ületanud kohustuslike koolituste arv ${v.topic ?? "0"}. Ülevaatest näete, kes peab veel millise koolituse läbima.`,
    button: "Ava ülevaade",
    expiry: "Seda ülevaadet saate esmaspäeviti seni, kuni mõni koolitus on tähtaja ületanud.",
    ignore: "Saate selle organisatsiooni administraatorina.",
  },
  premium_started: {
    subject: (v) => `${v.organisation}: teie Pro tellimus`,
    intro: () =>
      `Täname, et tellisite Pro. Siin on teie lepingu kinnitus koos tellitu andmetega; palun säilitage see e-kiri.`,
    button: "Ava Pro",
    expiry: "Lepingu saate igal ajal lõpetada jaotises „Minu konto“ → „Lepingud“; tingimustes on kirjas, kuidas.",
    ignore: "Kui te Pro ei tellinud, taganege ülaloleva lingi kaudu või vastake meile.",
  },
  premium_trial_ending: {
    subject: (v) => `${v.organisation}: teie tasuta Pro prooviperiood lõpeb ${v.when ?? ""}`,
    intro: (v) =>
      `Teie tasuta Pro prooviperiood lõpeb ${v.when ?? ""}. Pärast seda on hind ${v.topic ?? ""}. Kui te ei soovi jätkata, lõpetage leping enne seda; siis ei võeta teilt tasu.`,
    button: "Ava Pro",
    expiry: "Lõpetage leping jaotises „Minu konto“ → „Lepingud“; tingimustes on kirjas, kuidas.",
    ignore: "Saate selle e-kirja, sest teie prooviperiood hakkab lõppema.",
  },
  premium_year_ending: {
    subject: (v) => `${v.organisation}: teie esimene Pro aasta lõpeb ${v.when ?? ""}`,
    intro: (v) =>
      `Teie esimene Pro aasta lõpeb ${v.when ?? ""}. Pärast seda jätkub Pro igakuiselt hinnaga ${v.topic ?? ""} ja selle saab igal ajal kuu lõpuks lõpetada. Kui te ei soovi jätkata, lõpetage leping hiljemalt kuupäeval ${v.when ?? ""}.`,
    button: "Ava Pro",
    expiry: "Lõpetage leping jaotises „Minu konto“ → „Lepingud“; tingimustes on kirjas, kuidas.",
    ignore: "Saate selle e-kirja, sest teie aastapaketi esimene aasta hakkab lõppema.",
  },
  premium_cancelled: {
    subject: (v) => `${v.organisation}: teie Pro lepingu lõpetamine`,
    intro: (v) =>
      `Oleme kätte saanud teie Pro lepingu lõpetamise avalduse (${v.when ?? ""}). Pro lõpeb ${v.topic ?? ""}; pärast seda tasu enam ei võeta. Seni saate kõike kasutada ja lõpetamise oma Pro lehel tagasi võtta.`,
    button: "Ava Pro",
    expiry: "Säilitage see e-kiri lepingu lõpetamise kinnitusena.",
    ignore: "Kui te lepingut ei lõpetanud, võtke lõpetamine oma Pro lehel tagasi või vastake meile.",
  },
  premium_withdrawn: {
    subject: (v) => `${v.organisation}: teie taganemine Pro lepingust`,
    intro: (v) =>
      `Oleme kätte saanud teie taganemisavalduse Pro lepingust (${v.when ?? ""}). Teie tellimus on lõppenud.${v.topic ? ` Summa ${v.topic} tagastatakse teie makseviisile 14 päeva jooksul.` : " Teilt tasu ei võetud."}`,
    button: "Ava Pro",
    expiry: "Säilitage see e-kiri taganemise kinnitusena.",
    ignore: "Kui te lepingust ei taganenud, vastake sellele e-kirjale.",
  },
  premium_review: {
    subject: (v) => `${v.organisation}: oleme saanud teie Pro kohta käiva avalduse`,
    intro: (v) =>
      `Oleme kätte saanud teie Pro lepingut puudutava avalduse (${v.when ?? ""}). ${v.topic ?? ""} Meie meeskond vaatab selle üle ja võtab teiega ühendust.`,
    button: "Ava Pro",
    expiry: "Säilitage see e-kiri kättesaamise kinnitusena.",
    ignore: "Kui te seda ei saatnud, vastake sellele e-kirjale.",
  },
  declaration_received: {
    subject: (v) => `${v.organisation}: saime teie avalduse kätte`,
    intro: (v) => `Saime teie lepingut puudutava avalduse kätte ${v.when ?? ""}. ${v.topic ?? ""}`,
    button: "Ava ostud",
    expiry: "Hoidke see e-kiri alles kättesaamise kinnitusena.",
    ignore: "Kui te seda ei saatnud, vastake sellele e-kirjale.",
  },
  marketplace_seller_missing: {
    subject: (v) => `${v.organisation}: turuplatsi väljamakse ootab teie müüja andmeid`,
    intro: (v) =>
      `${v.organisation} on teeninud tulu platvormi turuplatsi kaudu tehtud müügist, kuid väljamakse ootab: platvormile vajalikud müüja andmed pole veel täielikud (või isearveldamises pole kokku lepitud). Täitke need jaotises Müük ja maksed; järgmine väljamaksevoor hõlmab siis ka selle väljamakse.`,
    button: "Ava müüja andmed",
    expiry: "Saate selle, kui väljamaksevoor jätab teie organisatsiooni sel põhjusel välja.",
    ignore: "Saate selle organisatsiooni administraatorina.",
  },
  plan_change_blocked: {
    subject: (v) => `${v.organisation} — Kavandatud paketivahetus võeti tagasi`,
    intro: (v) =>
      `Lisa ${v.topic ?? ""} vajab endiselt teie praegust paketti. Kuupäevale ${v.when ?? ""} kavandatud paketivahetus ja sellega seotud lisade lõpetamised võeti tagasi.`,
    button: "Vaata paketti ja lisasid",
    expiry: "Valige teine kuupäev või lõpetage lisa enne uue paketivahetuse kavandamist.",
    ignore: "Saate selle teate organisatsiooni administraatorina.",
  },
  plan_usage: {
    subject: (v) => `${v.organisation}: paketi kvoot on ${v.count ?? 0} % ulatuses kasutatud`,
    intro: (v) =>
      `Organisatsioon ${v.organisation} on sel kuul kasutanud ${v.count ?? 0} % oma paketi kvoodist „${v.topic ?? ""}“ (${v.when ?? ""}). ${(v.count ?? 0) >= 100 ? "Õppimine jätkub; kvooti ületavaid uusi faile, ruume ega otsetundide osalejaid ei võeta vastu seni, kuni te pole paketti suuremaks muutnud või ruumi vabastanud." : "Praegu ei muutu midagi; 100 % juures ei võeta enam vastu kvooti ületavaid uusi faile, ruume ega otsetundide osalejaid."}`,
    button: "Ava pakett ja kasutamine",
    expiry: "Saate selle iga kvoodi kohta kord kuus 80 % ja 100 % juures.",
    ignore: "Saate selle organisatsiooni administraatorina.",
  },
  beta_plan_ending: {
    subject: (v) =>
      v.count !== undefined
        ? `${v.organisation}: teie beetapakett lõpeb ${v.count} päeva pärast`
        : `${v.organisation}: teie beetapakett lõpeb ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} testib meie suletud beetas paketti ${v.topic ?? ""}. Beeta lõpeb ${v.when ?? ""}. Seni saate jaotises „Pakett“ valida oma paketi, ka väiksema: see asendab beetapaketi kohe. Ilma oma paketita jätkab ${v.organisation} seejärel paketiga Free; midagi ei lähe kaduma ja paketi saate tellida igal ajal.`,
    button: "Vali pakett",
    expiry: "Saate selle sõnumi, kui beeta lõpp määratakse või seda muudetakse, ning veel kord nädal enne seda.",
    ignore: "Saate selle, sest haldate oma organisatsiooni rahaasju.",
  },
  pro_monthly: {
    subject: (v) => `${v.organisation}: teie selle kuu õppimine`,
    intro: () => `Siin on ülevaade teie õppimisest:`,
    button: "Ava minu statistika",
    expiry: "Saate selle kord kuus, sest olete kuuaruande sisse lülitanud.",
    ignore: "Selle saate välja lülitada jaotises Minu statistika.",
  },
  account_deletion_scheduled: {
    subject: (v) => `Teie ${v.organisation} konto kustutatakse`,
    intro: (v) =>
      `Nagu soovisite, on teie konto keskkonnas ${v.organisation} nüüd deaktiveeritud: teid on kõikjalt välja logitud ja te ei saa sisse logida. See kustutatakse koos kogu sisuga lõplikult ${v.when ?? ""}.`,
    button: "Jäta konto alles",
    expiry: "Seni saab selle lingiga kustutamise üks kord tagasi võtta. Pärast seda ei saa kontot taastada.",
    ignore: "Kui te konto kustutamist ei taotlenud, avage link ja muutke oma parool.",
  },
  account_deleted: {
    subject: (v) => `Teie konto keskkonnas ${v.organisation} on kustutatud`,
    intro: (v) =>
      `Teie soovi kohaselt on teie konto keskkonnas ${v.organisation} ja kogu selle sisu kustutatud. Andmed, mida teie organisatsioonid peavad säilitama, näiteks läbitud kohustuslikud koolitused, jäävad alles ilma teie nimeta.`,
    button: "Mine veebisaidile",
    expiry: "Uue konto saate luua igal ajal.",
    ignore: "Kui te oma kontot ei kustutanud, võtke meiega kohe ühendust.",
  },
  account_inactive: {
    subject: (v) => `Teie konto keskkonnas ${v.organisation} kustutatakse ${v.when ?? ""}`,
    intro: (v) =>
      `Teie kontole keskkonnas ${v.organisation} ei ole peaaegu kaks aastat keegi sisse loginud. Tasuta kontod, mida 24 kuud ei kasutata, kustutame koos kogu sisuga. Kui te sisse ei logi, kustutame teie konto ${v.when ?? ""}.`,
    button: "Logi sisse ja hoia konto alles",
    expiry:
      "Piisab ühest sisselogimisest: 24 kuud algavad uuesti. Dokumendid, mida peame seaduse järgi säilitama, näiteks arved, jäävad selleks ajaks alles.",
    ignore: "Kui te kontot enam ei vaja, ei pea te midagi tegema.",
  },
  account_inactive_erased: {
    subject: (v) => `Teie konto keskkonnas ${v.organisation} on kustutatud`,
    intro: (v) =>
      `Teie kontole keskkonnas ${v.organisation} ei loginud 24 kuu jooksul keegi sisse. Nagu 30 päeva eest teatasime, kustutasime selle koos kogu sisuga. Andmed, mida teie organisatsioonid peavad säilitama, näiteks läbitud kohustuslikud koolitused, jäävad alles ilma teie nimeta.`,
    button: "Mine veebisaidile",
    expiry: "Uue konto saate luua igal ajal. Arved, mida peame seaduse järgi säilitama, jäävad selleks ajaks alles.",
    ignore: "Saate selle e-kirja, sest konto oli loodud selle aadressiga.",
  },
  passkey_added: {
    subject: (v) => `Uus pääsuvõti teie kontol keskkonnas ${v.organisation}`,
    intro: (v) =>
      `Teie kontole keskkonnas ${v.organisation} lisati just uus pääsuvõti „${v.topic ?? ""}“. Sellega logite sellel seadmel sisse sõrmejälje, näo või seadme PIN-koodiga.`,
    button: "Vaata oma pääsuvõtmeid",
    expiry: "Teie teised pääsuvõtmed töötavad edasi.",
    ignore:
      "Kas see polnud teie? Eemaldage pääsuvõti kohe jaotises Minu konto → Sisselogimine ja turvalisus ning vahetage parool.",
  },
  device_paired: {
    subject: (v) => `Teie kontoga keskkonnas ${v.organisation} ühendati uus seade`,
    intro: (v) =>
      `Rakendus Learning Companion seadmel „${v.topic ?? ""}“ ühendati just teie kontoga keskkonnas ${v.organisation}. See saab nüüd sellel seadmel näidata teie kursusi, sõnumeid ja kohtumisi.`,
    button: "Vaata oma seadmeid",
    expiry: "Teie teised seadmed jäävad ühendatuks.",
    ignore: "Kas see polnud teie? Katkestage seadme ühendus kohe jaotises Minu konto → Seadmed ja vahetage parool.",
  },
  email_change_confirm: {
    subject: (v) => `Kinnitage oma uus e-posti aadress keskkonnas ${v.organisation}`,
    intro: (v) =>
      `Soovisite edaspidi logida keskkonda ${v.organisation} sisse aadressiga ${v.topic ?? "see aadress"}. Kinnitage see alloleva nupuga, olles oma kontole sisse logitud. Seni jääb teie senine aadress kehtima.`,
    button: "Kinnita aadress",
    expiry: "Link töötab ühe korra, 24 tundi ja ainult siis, kui olete sisse logitud kontole, mis muudatust taotles.",
    ignore: "Kui te seda ei taotlenud, jätke see e-kiri tähelepanuta: midagi ei muutu.",
  },
  email_change_taken: {
    subject: (v) => `Keegi soovis kasutada seda e-posti aadressi keskkonnas ${v.organisation}`,
    intro: (v) =>
      `Keegi, kes on sisse logitud kontole keskkonnas ${v.organisation}, soovis edaspidi selle aadressiga sisse logida. Sellel aadressil on keskkonnas ${v.organisation} juba konto, seega midagi ei muudetud.`,
    button: "Logi sisse",
    expiry: "Kui see olite teie: logige sisse selle aadressiga või kustutage esmalt teine konto ja taotlege uuesti.",
    ignore: "Kui see ei olnud teie, ei pea te midagi tegema; teie konto jääb samaks.",
  },
  email_change_notice: {
    subject: (v) => `Teie konto e-posti aadress keskkonnas ${v.organisation} on muudetud`,
    intro: (v) =>
      `Aadress, millega logite keskkonda ${v.organisation} sisse, muudeti just aadressiks ${v.topic ?? ""}; muudatus kinnitati uuelt aadressilt. Kui see ei olnud teie, vastake kohe sellele e-kirjale või kirjutage meile${v.inviter ? ` aadressil ${v.inviter}` : ""}: kontrollime, et see olete teie, ja taastame teie aadressi.`,
    button: "Kirjutage meile",
    expiry:
      "Teid logiti välja kõigist seadmetest. Nüüdsest logite sisse uue aadressiga; sellele aadressile kontoga seotud e-kirju enam ei saadeta.",
    ignore: "Kui see olite teie, ei pea te midagi rohkem tegema.",
  },
  email_changed: {
    subject: (v) => `Teie e-posti aadress keskkonnas ${v.organisation} on muudetud`,
    intro: (v) =>
      `${v.inviter ?? "Administraator"} muutis e-posti aadressi, millega logite sisse keskkonda ${v.organisation}. Uus aadress on ${v.topic ?? ""}; teie parool jääb samaks.`,
    button: "Logi sisse",
    expiry: "Teid logiti välja kõigist seadmetest, kuhu olite sisse logitud.",
    ignore: "Kui te seda ei oodanud, võtke kohe ühendust oma organisatsiooni administraatoritega.",
  },
  voucher: {
    subject: (v) => `${v.organisation} saatis teile kupongi`,
    intro: (v) =>
      `${v.organisation} annab teile kupongi järgmiseks broneeringuks. Teie kood: ${v.topic ?? ""}${v.when ? ` (kehtib kuni ${v.when})` : ""}. Sisestage see broneerimisel; leiate selle ka jaotisest Minu õppimine.`,
    button: "Vaata pakkumisi",
    expiry: "Kupong on mõeldud ainult teile.",
    ignore:
      "Saate selle, sest nõustusite selle organisatsiooni teadetega. Nõusoleku saate tagasi võtta jaotises Minu õppimine.",
  },
  platform_invite: {
    subject: (v) => `Teid kutsutakse haldama keskkonda ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Administraator"} lisas teid keskkonda ${v.organisation} haldavasse meeskonda${v.topic ? ` (roll: ${v.topic})` : ""}. Sisselogimiseks valige parool.`,
    button: "Vali parool",
    expiry: "Link töötab ühe korra ja aegub 24 tunni pärast.",
    ignore: "Kui te seda ei oodanud, võite selle e-kirja tähelepanuta jätta: ilma lingita ei juhtu midagi.",
  },
  course_sources_changed: {
    subject: (v) => `Kursuse „${v.topic ?? ""}“ allikad on muutunud`,
    intro: (v) =>
      `Dokumendid, mille põhjal kursuse „${v.topic ?? ""}“ (${v.organisation}) õppetunnid on kirjutatud, on muutunud või eemaldatud (${v.count ?? 1} ${v.count === 1 ? "õppetund" : "õppetundi"}). Kontrollige neid, laske neist uus kavand koostada või kinnitage, et need on endiselt ajakohased.`,
    button: "Vaata kursus üle",
    expiry: "Teade sulgub, kui kõik märgitud õppetunnid on uuendatud või kinnitatud.",
    ignore: "Saate selle, sest vastutate selle kursuse eest.",
  },
  knowledge_upload_decided: {
    subject: (v) =>
      v.when === "approved"
        ? `Teie üleslaaditud fail „${v.topic ?? ""}“ kinnitati`
        : v.when === "rejected"
          ? `Teie üleslaaditud faili „${v.topic ?? ""}“ ei kinnitatud`
          : `Teie üleslaaditud fail „${v.topic ?? ""}“ kustutati`,
    intro: (v) =>
      v.when === "approved"
        ? `Organisatsiooni ${v.organisation} administraator kinnitas teie üleslaaditud faili „${v.topic ?? ""}“. See kuulub nüüd organisatsiooni teadmiste hulka.`
        : v.when === "rejected"
          ? `Organisatsiooni ${v.organisation} administraator ei kinnitanud teie üleslaaditud faili „${v.topic ?? ""}“. Sellest loetu on kustutatud.`
          : `Organisatsioonis ${v.organisation} ei otsustanud keegi 30 päeva jooksul teie üleslaaditud faili „${v.topic ?? ""}“ üle, seetõttu on sellest loetu kustutatud. Võite selle uuesti üles laadida.`,
    button: "Vaata oma üleslaadimisi",
    expiry: "Fail ise kustutati kohe pärast lugemist.",
    ignore: "Saate selle, sest laadisite selle faili üles.",
  },
  knowledge_uploads_waiting: {
    subject: () => "Üleslaadimised ootavad teie otsust",
    intro: (v) =>
      `${v.count ?? 1} ${v.count === 1 ? "fail, mille koolitajad" : "faili, mille koolitajad"} organisatsioonis ${v.organisation} üles laadisid, ${v.count === 1 ? "ootab" : "ootavad"} administraatorit. Kuni keegi ei otsusta, neid ei kasutata; 30 päeva pärast need kustutatakse.`,
    button: "Otsusta üleslaadimiste üle",
    expiry: "Saate selle kõige rohkem kord päevas, kuni üleslaadimised ootavad.",
    ignore: "Saate selle, sest haldate seda organisatsiooni.",
  },
  lms_guests_erasure: {
    subject: (v) => `${v.organisation}: teie õppeplatvormilt tulnud inimesed kustutatakse`,
    intro: (v) =>
      `Alates tänasest on inimesed, kes avavad ${v.organisation} kursuse õppeplatvormilt (cmi5, LTI), ainult selle kursuse külalised ja nad kustutatakse pärast seda. ${v.count ?? ""} inimest, kelle teie õppeplatvormid varem Academysse lõid, kustutatakse koos nende edenemisega ${v.when ?? ""}. Nende tulemused jäävad teie õppeplatvormile.`,
    button: "Ava Academy",
    expiry: "Teil ei ole vaja midagi teha. Kes soovib oma edenemist säilitada, saab luua oma Academy konto.",
    ignore: "Saate selle e-kirja, sest haldate oma organisatsiooni Academys.",
  },
  lms_link_request: {
    subject: (v) => `${v.organisation}: väline päring – kas see olete teie?`,
    intro: (v) =>
      `Keegi avas ${v.organisation} kursuse „${v.topic ?? ""}“ õppeplatvormilt tunnusega, mille te oma Academy kontoga sidusite. Ainult siis, kui see olite teie, kinnitage see Academys viie minuti jooksul; siis avaneb kursus teie enda edenemisega. Kui see ei olnud teie, valige „Ei“: sidumine blokeeritakse.`,
    button: "Vasta Academys",
    expiry: "Vastuseta avaneb kursus külalisena.",
    ignore: "Saate selle e-kirja, sest sidusite õppeplatvormi oma Academy kontoga.",
  },
  submission_graded: {
    subject: (v) =>
      v.when === "passed"
        ? `Teie esitatud töö „${v.topic ?? ""}“ on arvestatud`
        : v.when === "failed"
          ? `Teie esitatud töö „${v.topic ?? ""}“ ei ole arvestatud`
          : `Teie esitatud töö „${v.topic ?? ""}“ tagastati`,
    intro: (v) =>
      v.when === "passed"
        ? `${v.organisation} koolitaja hindas teie esitatud tööd „${v.topic ?? ""}“: arvestatud.`
        : v.when === "failed"
          ? `${v.organisation} koolitaja hindas teie esitatud tööd „${v.topic ?? ""}“: mittearvestatud. Saate selle õppetükis uuesti esitada.`
          : `${v.organisation} koolitaja tagastas teie esitatud töö „${v.topic ?? ""}“ ja palub muudatusi. Saate selle õppetükis uuesti esitada.`,
    button: "Ava õppetükk",
    expiry: "Tagasiside on õppetükis, mitte selles e-kirjas.",
    ignore: "Need e-kirjad saate välja lülitada jaotises Minu konto → Teated ja kalender.",
  },
  cancelled: {
    subject: (v) => `Tühistatud: ${v.topic ?? ""}`,
    intro: (v) => `Otsetund „${v.topic ?? ""}“ (korraldaja: ${v.organisation}, aeg: ${v.when ?? ""}) on tühistatud.`,
    button: "Vaata otsetunde",
    expiry: "Kui maksite selle eest, tagastab organisatsioon makse.",
    ignore: "Saate selle e-kirja, sest olite registreerunud.",
  },
  organisation_confirm: {
    subject: (v) => `Kinnitage oma e-posti aadress, et luua ${v.organisation}`,
    intro: (v) =>
      `Soovite luua organisatsiooni ${v.organisation} Academys. Kinnitage oma e-posti aadress: alles siis luuakse organisatsioon, teie administraatorikonto ja teie sisselogimine.`,
    button: "Kinnita ja loo organisatsioon",
    expiry: "Link töötab üks kord ja aegub 24 tunni pärast. Ilma selleta ei looda midagi.",
    ignore: "Kui te seda ei taotlenud, võite selle e-kirja eirata: ilma lingita ei juhtu midagi.",
  },
  welcome: {
    subject: (v) => `Kinnitage oma e-posti aadress keskkonnas ${v.organisation}`,
    intro: (v) =>
      `Tere tulemast keskkonda ${v.organisation}! Kinnitage oma e-posti aadress ja valige parool, seejärel saate kursusi leida ja õppima asuda.`,
    button: "Kinnita ja vali parool",
    expiry: "Link töötab ühe korra ja aegub 24 tunni pärast.",
    ignore: "Kui te ei registreerunud, võite selle e-kirja tähelepanuta jätta: ilma lingita ei juhtu midagi.",
  },
} satisfies Partial<Lang>;
