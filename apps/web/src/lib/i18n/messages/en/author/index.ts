// The author texts (`t("author.…")`), in parts of neighbouring sections; this index puts them together in the
// English key order, which every language's folder repeats. The course editor and its tools.
import course from "./course";
import items from "./items";
import tools from "./tools";

export default { ...course, ...items, ...tools };
