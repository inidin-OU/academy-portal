// The AI mentor: conversations, practice, voice, read-aloud, dictation and recordings.
import {
  CONSENT_TEXTS,
  type DictationResponse,
  type DraftSender,
  type MentorConversation,
  type MentorMessage,
  type MyDictationView,
  type MyReadAloudView,
  type MySpeechRecognitionView,
  type MyVoiceView,
  type PartnerFeedback,
  type PracticeSet,
  type PronunciationResult,
  type QuestionResult,
  type RealtimeSessionView,
  type VoiceAgentRequest,
  type VoiceUsageRequest,
} from "@academy/contracts";
import { download, post, put, request, uploadWithProgress } from "../api-core";

/** The AI mentor's calls. */
export const mentorApi = {
  mentorConversations: (token: string) =>
    request<{ conversations: MentorConversation[] }>("/v1/mentor/conversations", { token }),
  mentorConversation: (token: string, id: string) =>
    request<{ conversation: MentorConversation }>(`/v1/mentor/conversations/${id}`, { token }),
  createMentorConversation: (token: string, courseId?: string, scope: MentorConversation["scope"] = "courses") =>
    post<{ conversation: MentorConversation }>("/v1/mentor/conversations", courseId ? { courseId } : { scope }, token),
  /** One of the companion's answers read aloud (plain text, at most 4000 characters): the audio, not stored; 409 `speech_not_connected` without a voice. */
  /** Reads text aloud; `language` for a passage in another language than mine (a partner's, ADR 0219). */
  mentorSpeech: (token: string, text: string, language?: string) =>
    download("/v1/mentor/speech", token, language ? { text, language } : { text }),
  /** My own voice for what is read aloud to me, among the voices of the provider that reads to me, in my language. */
  myVoice: (token: string) => request<MyVoiceView>("/v1/me/voice", { token }),
  /** Chooses my voice; null goes back to the automatic one. 409 `speech_not_connected` when no voice reads to me. */
  saveMyVoice: (token: string, voice: string | null) => put<{ ok: true }>("/v1/me/voice", { voice }, token),
  /** A sample sentence in my language, read with this voice (before saving it), else with mine. */
  sampleMyVoice: (token: string, voice?: string) => download("/v1/me/voice/sample", token, voice ? { voice } : {}),
  /** Whether what the AI writes can be read aloud to me, with whose voice (ADR 0197). */
  myReadAloud: (token: string) => request<MyReadAloudView>("/v1/me/read-aloud", { token }),
  /** A text (plain, at most 4000 characters) read aloud in my voice: the audio, not stored. */
  readAloud: (token: string, text: string, language?: string) =>
    download("/v1/me/read-aloud", token, { text, ...(language ? { language } : {}) }),
  /** Whether I can speak into the AI's input fields, with whose speech recognition (ADR 0193). */
  myDictation: (token: string) => request<MyDictationView>("/v1/me/dictation", { token }),
  /** Who turns speech into text in my organisation, for transcripts and live captions (ADR 0318). */
  mySpeechRecognition: (token: string) => request<MySpeechRecognitionView>("/v1/me/speech-recognition", { token }),
  /** A spoken piece (16 kHz WAV) back as text; `language` when it isn't my profile's. */
  dictate: (token: string, audio: Blob, language?: string, purpose?: "dialog") =>
    uploadWithProgress<DictationResponse>(
      `/v1/me/dictation?${new URLSearchParams({ ...(language ? { language } : {}), ...(purpose ? { purpose } : {}) })}`,
      token,
      audio,
      { method: "POST" },
    ),
  /** My choice: send right after dictating (kept with me, ADR 0202). */
  saveDictationSettings: (token: string, autoSend: boolean) =>
    put<{ autoSend: boolean }>("/v1/me/dictation/settings", { autoSend }, token),
  /** Conversation mode: the person talked over the answer; the rest is not spoken. */
  stopVoice: (token: string, conversationId: string) =>
    request<void>(`/v1/mentor/conversations/${conversationId}/voice/stop`, { method: "POST", token }),
  /** A real-time recognition session (Mistral) for the conversation mode. */
  realtimeRecognition: (token: string, language?: string) =>
    post<RealtimeSessionView>(
      `/v1/me/voice/realtime-recognition${language ? `?language=${encodeURIComponent(language)}` : ""}`,
      {},
      token,
    ),
  /** A speech-to-speech session (OpenAI Realtime) in a companion conversation. */
  /** A live conversation (ADR 0235): with a practice session's or a language course's partner when given. */
  voiceAgent: (token: string, conversationId: string, body: VoiceAgentRequest = {}) =>
    post<RealtimeSessionView>(`/v1/mentor/conversations/${conversationId}/voice-agent`, body, token),
  voiceAgentTurn: (token: string, conversationId: string, said: string, answered: string, practiceRelayId?: string) =>
    request<void>(`/v1/mentor/conversations/${conversationId}/voice-agent/turns`, {
      method: "POST",
      body: JSON.stringify({ said, answered, practiceRelayId }),
      token,
    }),
  voiceUsage: (token: string, body: VoiceUsageRequest) =>
    request<void>("/v1/me/voice/usage", { method: "POST", body: JSON.stringify(body), token }),
  /** How a sentence was pronounced (16 kHz WAV) against its text. */
  assessPronunciation: (token: string, audio: Blob, text: string, language: string) =>
    uploadWithProgress<PronunciationResult>(
      `/v1/me/pronunciation?${new URLSearchParams({ text, language })}`,
      token,
      audio,
      { method: "POST" },
    ),
  recordingAudio: (token: string, id: string) => download(`/v1/me/recordings/${id}/audio`, token),
  recordingSettings: (token: string) =>
    request<{ keep: boolean; days: number }>("/v1/me/recordings/settings", { token }),
  setRecordingSettings: (token: string, keep: boolean, locale?: string) =>
    put<{ keep: boolean }>(
      "/v1/me/recordings/settings",
      { keep, ...(keep ? { version: CONSENT_TEXTS.keep_recordings.version, locale } : {}) },
      token,
    ),
  partnerFeedback: (token: string, conversationId: string, language: string, level?: string) =>
    post<PartnerFeedback>(
      `/v1/mentor/conversations/${conversationId}/partner-feedback`,
      { language, ...(level ? { level } : {}) },
      token,
    ),
  /** Minutes a day each person may speak with the AI (organisation administrators). */
  voiceMinutes: (token: string) => request<{ perPerson: number | null }>("/v1/admin/voice-minutes", { token }),
  setVoiceMinutes: (token: string, perPerson: number | null) =>
    put<{ perPerson: number | null }>("/v1/admin/voice-minutes", { perPerson }, token),
  mentorFeedback: (token: string, messageId: string, rating: 1 | -1) =>
    post(`/v1/mentor/messages/${messageId}/feedback`, { rating }, token),
  /** A draft from the knowledge written for another sender, without a new answer (ADR 0540). */
  changeDraftSender: (token: string, messageId: string, sender: DraftSender) =>
    post<{ message: MentorMessage }>(`/v1/mentor/messages/${messageId}/sender`, { sender }, token),
  deleteMentorConversation: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/mentor/conversations/${id}`, { method: "DELETE", token }),
  generatePractice: (token: string, courseId: string, count = 5) =>
    post<{ practice: PracticeSet }>("/v1/mentor/practice", { courseId, count }, token),
  answerPractice: (token: string, id: string, answers: Record<string, string[]>) =>
    post<{ score: number; results: QuestionResult[] }>(`/v1/mentor/practice/${id}/answers`, { answers }, token),
};
