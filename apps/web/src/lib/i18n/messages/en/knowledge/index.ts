// The knowledge texts (`t("knowledge.…")`), in parts of neighbouring sections; this index puts them together in the
// English key order, which every language's folder repeats. The organisation's knowledge base.
import setup from "./setup";
import documents from "./documents";
import access from "./access";

export default { ...setup, ...documents, ...access };
