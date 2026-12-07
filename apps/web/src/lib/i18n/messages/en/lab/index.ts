// The lab texts (`t("lab.…")`), in parts of neighbouring sections; this index puts them together in the English key
// order, which every language's folder repeats. The lab: projects, sessions, Git and the workplace lab.
import sessions from "./sessions";
import projects from "./projects";
import workplace from "./workplace";

export default { ...sessions, ...projects, ...workplace };
