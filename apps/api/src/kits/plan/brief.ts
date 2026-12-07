/** Each block's brief for its writer, in the course's language. */
import { KitPlanDidactics } from "@academy/contracts";

/** The brief's labels in the course's language: the content team reads it, the writer writes from it. */
export const BRIEF_LABELS: Record<
  string,
  {
    covers: string;
    approach: string;
    practice: string;
    quiz: string;
    diagram: string;
    picture: string;
    video: string;
    research: string;
    checks: string;
    environment: string;
    local: string;
    setup: string;
  }
> = {
  de: {
    covers: "Inhalt",
    approach: "Vorgehen",
    practice: "Übung",
    quiz: "Wissenscheck (Fragen)",
    diagram: "Diagramm",
    picture: "Bild",
    video: "Erklärvideo (Skript und Folien)",
    research: "Beim Schreiben recherchieren und prüfen",
    checks: "Automatisch geprüft durch",
    environment: "Laborumgebung",
    local: "Eigene Umgebung (Docker Compose, offline)",
    setup:
      "Richtet die eigene Umgebung ein: docker-compose.yml mit den Diensten, Starten, Stoppen, Zurücksetzen, eine Prüfung, dass alles läuft, und dass es nach dem ersten Herunterladen offline geht",
  },
  en: {
    covers: "Covers",
    approach: "Approach",
    practice: "Practice",
    quiz: "Knowledge check (questions)",
    diagram: "Diagram",
    picture: "Picture",
    video: "Explanatory video (script and slides)",
    research: "Research and verify when writing",
    checks: "Checked automatically by",
    environment: "Lab environment",
    local: "Own environment (Docker Compose, offline)",
    setup:
      "Sets up the own environment: docker-compose.yml with the services, start, stop, reset, a check that everything runs, and that it works offline once the images are pulled",
  },
  fr: {
    covers: "Contenu",
    approach: "Démarche",
    practice: "Exercice",
    quiz: "Vérification des acquis (questions)",
    diagram: "Diagramme",
    picture: "Image",
    video: "Vidéo explicative (script et diapositives)",
    research: "À rechercher et vérifier lors de la rédaction",
    checks: "Vérifié automatiquement par",
    environment: "Environnement du labo",
    local: "Environnement personnel (Docker Compose, hors ligne)",
    setup:
      "Met en place l'environnement personnel : docker-compose.yml avec les services, démarrer, arrêter, réinitialiser, une vérification que tout fonctionne, et hors ligne une fois les images téléchargées",
  },
  es: {
    covers: "Contenido",
    approach: "Enfoque",
    practice: "Práctica",
    quiz: "Comprobación (preguntas)",
    diagram: "Diagrama",
    picture: "Imagen",
    video: "Vídeo explicativo (guion y diapositivas)",
    research: "Investigar y verificar al redactar",
    checks: "Comprobado automáticamente con",
    environment: "Entorno del laboratorio",
    local: "Entorno propio (Docker Compose, sin conexión)",
    setup:
      "Prepara el entorno propio: docker-compose.yml con los servicios, iniciar, detener, restablecer, una comprobación de que todo funciona y que va sin conexión una vez descargadas las imágenes",
  },
  it: {
    covers: "Contenuti",
    approach: "Approccio",
    practice: "Esercizio",
    quiz: "Verifica (domande)",
    diagram: "Diagramma",
    picture: "Immagine",
    video: "Video esplicativo (copione e slide)",
    research: "Da ricercare e verificare durante la scrittura",
    checks: "Verificato automaticamente con",
    environment: "Ambiente del laboratorio",
    local: "Ambiente proprio (Docker Compose, offline)",
    setup:
      "Prepara l'ambiente proprio: docker-compose.yml con i servizi, avvio, arresto, ripristino, una verifica che tutto funzioni e che vada offline una volta scaricate le immagini",
  },
  et: {
    covers: "Sisu",
    approach: "Lähenemine",
    practice: "Harjutus",
    quiz: "Teadmiste kontroll (küsimused)",
    diagram: "Diagramm",
    picture: "Pilt",
    video: "Selgitav video (stsenaarium ja slaidid)",
    research: "Uurida ja kontrollida kirjutamise käigus",
    checks: "Automaatsed kontrollid",
    environment: "Laborikeskkond",
    local: "Oma keskkond (Docker Compose, võrguühenduseta)",
    setup:
      "Seab üles oma keskkonna: docker-compose.yml koos teenustega, käivitamine, peatamine, lähtestamine, kontroll, et kõik töötab, ning see, et pärast konteineritõmmiste allalaadimist töötab kõik võrguühenduseta",
  },
};

/** What a block's author gets from the design: its points, how it is taught and practised, what to research. */
export function blockBrief(
  outline: string[],
  didactics: KitPlanDidactics["blocks"][number] | undefined,
  language = "en",
  environment: string | null = null,
  local: KitPlanDidactics["localEnvironment"] = null,
): string {
  const l = BRIEF_LABELS[language] ?? BRIEF_LABELS.en!;
  const lines = [`${l.covers}:`, ...outline.map((o) => `- ${o}`)];
  if (didactics) {
    lines.push(`${l.approach}: ${didactics.approach}`);
    lines.push(`${l.practice} (${didactics.practice.kind}): ${didactics.practice.task}`);
    if (didactics.practice.checks?.length) lines.push(`${l.checks}: ${didactics.practice.checks.join(", ")}`);
    if (environment && didactics.practice.kind.startsWith("lab")) lines.push(`${l.environment}: ${environment}`);
    if (local && (didactics.practice.kind === "local-lab" || didactics.key === local.setupBlock)) {
      lines.push(
        `${l.local}: ${local.services.map((x) => `${x.name} (${x.image}): ${x.purpose}`).join("; ")}. ${local.requirements}`,
      );
      if (didactics.key === local.setupBlock) lines.push(`${l.setup}. ${local.labCannot}`);
    }
    if (didactics.quizQuestions > 0) lines.push(`${l.quiz}: ${didactics.quizQuestions}`);
    for (const g of didactics.diagrams) lines.push(`${l.diagram} (${g.kind}): ${g.purpose}`);
    for (const i of didactics.images) lines.push(`${l.picture}: ${i}`);
    if (didactics.video) lines.push(l.video);
    if (didactics.research.length) lines.push(`${l.research}:`, ...didactics.research.map((r) => `- ${r}`));
  }
  return lines.join("\n").slice(0, 8000);
}
