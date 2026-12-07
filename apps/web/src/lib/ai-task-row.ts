import {
  AI_SINGLE_PROVIDER,
  AI_SPEECH_MOODS,
  MAX_ROUTE_MODELS,
  type AiPurpose,
  type AiSpeechPurpose,
} from "@academy/contracts";

/**
 * The course factory's checks (the API's KIT_TASK_PROFILE, `apart`): they list who may check, not backups. A check is
 * a second opinion and never takes the provider whose work it checks (ADR 0181).
 */
export const FACTORY_CHECKS: readonly AiPurpose[] = [
  "chat.studio.block_check",
  "chat.studio.check",
  "chat.studio.third_check",
];

/**
 * What a task's row in the set-up shows besides its providers: how many it takes, a speech output task's fixed mood
 * (the first its voice can do: Mistral; other voices find their tone themselves), and how its further providers are
 * named: "Other provider n" for a check, "Backup n" for the rest.
 */
export const taskRowShape = (purpose: AiPurpose) => ({
  max: AI_SINGLE_PROVIDER.includes(purpose) ? 1 : MAX_ROUTE_MODELS,
  moods: purpose.startsWith("speech.") ? AI_SPEECH_MOODS[purpose as AiSpeechPurpose] : null,
  ...(FACTORY_CHECKS.includes(purpose)
    ? ({
        slot: "aiSetup.tasks.checker",
        label: "aiSetup.tasks.checkerLabel",
        add: "aiSetup.tasks.addChecker",
        addLabel: "aiSetup.tasks.addCheckerLabel",
      } as const)
    : ({
        slot: "aiSetup.tasks.backup",
        label: "aiSetup.tasks.backupLabel",
        add: "aiSetup.tasks.addBackup",
        addLabel: "aiSetup.tasks.addBackupLabel",
      } as const)),
});
