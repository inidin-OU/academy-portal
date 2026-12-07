// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/age";
import type { Widen } from "../../types";

export default {
  groups: {
    under_6: "Menos de 6",
    "6_9": "6–9",
    "10_13": "10–13",
    "14_15": "14–15",
    "16_17": "16–17",
    "18_plus": "18 o más",
  },
  engagement: {
    employee: "Empleado/a",
    apprentice: "Aprendiz",
    dual_student: "Estudiante dual",
    working_student: "Estudiante que trabaja / asistente estudiantil",
    intern: "Becario/a",
    pupil_internship: "Prácticas escolares",
    trainee: "Graduado/a en formación",
    temporary: "Temporal / trabajo por horas",
    external: "Externo (autónomo, ETT, proveedor)",
    manager: "Directivo/a",
    other: "Otro",
  },
  kinds: {
    business: "Empresa",
    university: "Universidad",
    nonprofit: "Organización sin ánimo de lucro",
    school: "Escuela",
    kindergarten: "Escuela infantil",
  },
  kindLabel: "Tipo de organización",
  kindHint:
    "Las organizaciones de tipo empresa forman a su personal y aprendices u ofrecen formación. Seguirán escuelas, universidades y otros tipos.",
  adult: "Tengo al menos 18 años.",
  ownerAdult: "Tengo al menos 18 años.",
  fields: {
    age: "Grupo de edad",
    ageHint: "Solo se guarda el grupo, nunca la fecha de nacimiento.",
    engagement: "Situación",
    choose: "Elija una opción",
  },
  gate: {
    title: "Antes, una pregunta rápida",
    intro:
      "Su grupo de edad y su situación en la organización deciden qué funciones de IA tiene disponibles y cómo funcionan. Hasta entonces, las funciones de IA quedan cerradas; todo lo demás funciona como siempre.",
    introPlatform:
      "La plataforma está abierta a adultos en este momento. Confirme su edad para iniciar cursos y utilizar las funciones de IA.",
    preset: "Su organización ha fijado su situación.",
    why: "Las personas menores de 18 años tienen una protección especial.",
    save: "Guardar",
    saving: "Guardando…",
  },
  profile: {
    managed: "Su organización gestiona este dato; diríjase a ella si algo no es correcto.",
    self: "Lo ha confirmado usted.",
    conflict: "Lo que ha indicado difiere de lo que fijó su organización; hasta aclararlo, cuenta el grupo más joven.",
  },
  people: {
    age: "Edad y situación",
    unknown: "Edad desconocida",
    conflict: "distinto",
    conflictHint: "La persona indicó otro grupo de edad. Cuenta el más joven hasta que usted lo aclare.",
    save: "Guardar edad y situación",
    external: "Los estudiantes independientes indican su edad ellos mismos.",
  },
  import: {
    ageGroup: "La organización no puede tener este grupo de edad (14_15, 16_17, 18_plus).",
    status: "Situación desconocida (por ejemplo employee, apprentice, working_student).",
    minor: "menor de 18",
    columns: "Columnas opcionales: grupo de edad (14_15, 16_17, 18_plus) y situación (employee, apprentice, …).",
  },
  rules: {
    status: "Situación",
  },
  minors: {
    title: "Menores en formación",
    hint: "Las personas menores de 18 años (aprendices, estudiantes duales, prácticas) pueden usar las funciones de IA pensadas para ellas, con una protección especial: cada frase se comprueba antes de mostrarse o leerse, sin conversación de voz a voz, sin grabaciones salvo que lo elijan, las conversaciones se borran a los 90 días y el compañero de aprendizaje solo anota lo que aprenden. Las demás herramientas de IA siguen cerradas para ellas.",
    count: "Personas menores de 18 aquí: {count}",
    off: "Desactivado: los menores de 18 tienen los cursos, pero no las funciones de IA.",
    lawful: "Empleamos a estas personas legalmente y respetamos la normativa laboral de menores de nuestro país.",
    provider: "Nuestros proveedores de IA permiten el uso por menores de 18 años.",
    contact: "Persona de contacto para menores",
    contactHint:
      "Por ejemplo, la persona responsable de formación o RR. HH., con correo electrónico. El compañero de aprendizaje la nombra cuando una persona joven necesita ayuda fuera del aprendizaje.",
    switchOn: "Abrir las funciones de IA a menores",
    switchOff: "Volver a cerrarlas",
    on: "Abierto a menores desde el {when}.",
    rules: "Su protección se aplica en cada función de IA que pueden usar.",
    assessmentTitle: "Pruebas de nivel y justificantes de aprendizaje para menores",
    assessmentHint:
      "Desactivado por defecto. Actívelo solo cuando su organización lo haya revisado por sí misma (Reglamento europeo de IA, protección de datos) y pueda asumir la responsabilidad.",
    assessmentCheck:
      "Nuestra organización ha revisado las pruebas de nivel y los justificantes de aprendizaje para menores de 18 años y asume la responsabilidad.",
    assessmentSwitchOn: "Activar",
    assessmentOff: "Desactivar",
    assessmentOn: "Activado desde el {when}.",
    assessmentLocked: "La plataforma no lo permite en este momento.",
  },
} satisfies Widen<typeof en>;
