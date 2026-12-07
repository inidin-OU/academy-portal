"use client";

/** Authoring a course: topics, quiz questions and video learning objects, each in authoring/. */
export { topicKey, topicLabel, TopicInput } from "./authoring/topics";
export {
  emptyQuestion,
  questionComplete,
  QuestionEditor,
  type QuizRules,
  QuizRulesEditor,
  QuizBuilder,
} from "./authoring/quiz";
export { VideoPanel } from "./authoring/video";
