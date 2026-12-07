/** Canvas templates, part 5 of 5: reflection. */
import type { Template } from "./common";

export const templates5: Template[] = [
  {
    id: "reflection",
    star: false,
    who: ["S", "M", "T"],
    name: {
      de: "Reflexion und Transfer",
      en: "Reflection and transfer",
      fr: "Réflexion et transfert",
      es: "Reflexión y transferencia",
      it: "Riflessione e trasferimento",
      et: "Refleksioon ja ülekanne",
    },
    about: {
      de: "Für Kursabschluss und Lernportfolio: Erkenntnis, Beleg, offene Schwierigkeit, Anwendung anderswo.",
      en: "For the end of a course and a portfolio: insight, evidence, difficulty, use elsewhere.",
      fr: "Pour la fin du cours et le portfolio : découverte, preuve, difficulté, application ailleurs.",
      es: "Para cerrar el curso y el portafolio: hallazgo, prueba, dificultad, aplicación en otro lugar.",
      it: "Per fine corso e portfolio: scoperta, prova, difficoltà, applicazione altrove.",
      et: "Kursuse lõpuks ja õpimapi jaoks: uus arusaam, tõend, raskus, kasutamine mujal.",
    },
    steps: [
      {
        h: {
          de: "Neue Erkenntnis",
          en: "New insight",
          fr: "Nouvelle découverte",
          es: "Nuevo hallazgo",
          it: "Nuova scoperta",
          et: "Uus arusaam",
        },
        q: {
          de: "Was wissen oder können Sie jetzt, was vorher nicht ging?",
          en: "What do you know or can do now that you couldn’t before?",
          fr: "Que savez-vous ou savez-vous faire maintenant que vous ne saviez pas avant ?",
          es: "¿Qué sabe o puede hacer ahora que antes no podía?",
          it: "Cosa sa o sa fare ora che prima non sapeva?",
          et: "Mida te nüüd teate või oskate, mida varem ei osanud?",
        },
        k: "notes",
      },
      {
        h: { de: "Beleg", en: "Evidence", fr: "Preuve", es: "Prueba", it: "Prova", et: "Tõend" },
        q: {
          de: "Eine Arbeit, die das zeigt.",
          en: "A piece of work that shows it.",
          fr: "Un travail qui le montre.",
          es: "Un trabajo que lo muestre.",
          it: "Un lavoro che lo mostri.",
          et: "Töö, mis seda näitab.",
        },
        k: "file",
      },
      {
        h: {
          de: "Verbleibende Schwierigkeit",
          en: "Remaining difficulty",
          fr: "Difficulté restante",
          es: "Dificultad pendiente",
          it: "Difficoltà residua",
          et: "Allesjäänud raskus",
        },
        q: {
          de: "Was fällt Ihnen noch schwer?",
          en: "What is still hard for you?",
          fr: "Qu’est-ce qui reste difficile pour vous ?",
          es: "¿Qué le sigue costando?",
          it: "Cosa trova ancora difficile?",
          et: "Mis on teile veel raske?",
        },
        k: "notes",
      },
      {
        h: {
          de: "Anwendung anderswo",
          en: "Use elsewhere",
          fr: "Application ailleurs",
          es: "Aplicación en otro lugar",
          it: "Applicazione altrove",
          et: "Kasutamine mujal",
        },
        q: {
          de: "Wo können Sie das in einem anderen Zusammenhang nutzen?",
          en: "Where can you use this in another context?",
          fr: "Où pouvez-vous l’utiliser dans un autre contexte ?",
          es: "¿Dónde puede usarlo en otro contexto?",
          it: "Dove può usarlo in un altro contesto?",
          et: "Kus saate seda mõnes teises kontekstis kasutada?",
        },
        k: "text",
      },
    ],
  },
];
